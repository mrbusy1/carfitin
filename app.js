/* ============================================================
   Carfitin 3.0 — application logic
   Offline-first, no limits: multi-car compare, advanced garage fit,
   cost to drive, towing, full library, insights, saved workspace.
   Design and developed by Mr.Busy
   ============================================================ */
(() => {
  'use strict';

  const D = window.CR_DATA;
  const CARS = D.cars;
  const STATES = D.states;
  const PRESETS = D.garagePresets;
  const META = D.meta;
  const DESKTOP = window.CR_DESKTOP || null;
  const STORE_KEY = 'carfitin.desktop.v3';
  const LEGACY_KEY = 'carruler.desktop.v2';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const avg = (a) => (a.length ? sum(a) / a.length : 0);

  /* ---------------- units ---------------- */
  const UNITS = {
    in: { f: 1, d: 1, s: '″' },
    cm: { f: 2.54, d: 0, s: ' cm' },
    ft: { f: 1 / 12, d: 2, s: ' ft' },
    m: { f: 0.0254, d: 2, s: ' m' },
  };
  function fmtLen(v, unit) {
    if (v == null || !isFinite(v)) return '—';
    const u = UNITS[unit || state.units] || UNITS.in;
    return (v * u.f).toFixed(u.d) + u.s;
  }
  function fmtDelta(v) {
    if (v == null || !isFinite(v)) return '—';
    const u = UNITS[state.units];
    return (v > 0 ? '+' : '') + (v * u.f).toFixed(u.d) + u.s;
  }
  const money = (v) => (v == null ? '—' : '$' + Math.round(v).toLocaleString('en-US'));
  const money2 = (v) => (v == null ? '—' : '$' + v.toFixed(2));
  const int = (v) => (v == null ? '—' : Math.round(v).toLocaleString('en-US'));
  const pct = (v) => (v * 100).toFixed(0) + '%';

  /* ---------------- state ---------------- */
  const defaults = () => ({
    view: 'dashboard',
    units: 'in',
    theme: 'dark',
    compare: { keys: [], overlay: false },
    garage: {
      carKey: null, presetId: 'two-car',
      dims: { depthIn: 240, widthIn: 240, doorWidthIn: 192, doorHeightIn: 84 },
      roofBox: false, roofIn: 16, mirrorIn: 9, nCars: 1,
      walkIn: 36, swingIn: 24,
    },
    cost: {
      state: 'US', miles: 13500, custom: false,
      prices: { gas: 4.15, premium: 5.06, diesel: 6.34, elecCents: 19.22 },
      picks: [],
    },
    towing: { q: '', min: 0, sort: 'max', open: null },
    library: { q: '', make: '', group: '', sort: 'name', currentOnly: false, favOnly: false, maxLen: 300, maxPrice: 200000, limit: 60 },
    favorites: [],
    customCars: [],
    savedComparisons: [],
    garageProfiles: [],
    settings: { defaultState: 'US', showPlaceholders: true },
  });

  let state = defaults();
  try {
    // Carfitin 3.0 renamed the store key; adopt the CarRuler Desktop workspace
    // once so favourites, saved comparisons and garage profiles survive the
    // rebrand instead of silently disappearing.
    let raw = localStorage.getItem(STORE_KEY);
    if (!raw) {
      const legacy = localStorage.getItem(LEGACY_KEY);
      if (legacy) { raw = legacy; localStorage.setItem(STORE_KEY, legacy); }
    }
    if (raw) {
      const p = JSON.parse(raw);
      const d = defaults();
      state = { ...d, ...p,
        compare: { ...d.compare, ...(p.compare || {}) },
        garage: { ...d.garage, ...(p.garage || {}), dims: { ...d.garage.dims, ...((p.garage || {}).dims || {}) } },
        cost: { ...d.cost, ...(p.cost || {}), prices: { ...d.cost.prices, ...((p.cost || {}).prices || {}) } },
        towing: { ...d.towing, ...(p.towing || {}) },
        library: { ...d.library, ...(p.library || {}) },
        settings: { ...d.settings, ...(p.settings || {}) },
      };
    }
  } catch (_) { /* corrupted storage */ }
  state.view = 'dashboard';

  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* quota */ }
  }
  function resetWorkspace() {
    const theme = state.theme, units = state.units;
    localStorage.removeItem(STORE_KEY);
    state = defaults(); state.theme = theme; state.units = units;
    seed(); save(); render(); toast('Workspace reset', 'ok');
  }

  /* ---------------- data helpers ---------------- */
  const allCars = () => CARS.concat(state.customCars);
  let INDEX = new Map();
  function reindex() { INDEX = new Map(allCars().map((c) => [c.key, c])); }
  const getCar = (k) => INDEX.get(k) || null;
  function firstCar(make, model) {
    return CARS.find((c) => c.make === make && c.model === model) || CARS[0];
  }
  // Body/configuration variants used to share one key, so show a compact suffix
  // to keep e.g. the seven F-150 cab/bed combinations distinguishable.
  const disp = (c) => c ? c.name + (c.variantShort ? ' · ' + c.variantShort : '') : '';
  function carLabel(c) { return c ? disp(c) + ' · ' + c.years : ''; }
  const searchText = (c) => (c.name + ' ' + (c.variant || '') + ' ' + c.make + ' ' +
    (c.body || '') + ' ' + c.years).toLowerCase();
  const COLORS = ['#8b7bff', '#4d8dff', '#35d6a4', '#f7b955', '#ff6b9d', '#38bdf8'];

  /* Tow ratings in the source are published once per model, then attached to
     every body/generation variant of that car (e.g. all 13 F-150 variants
     carry the same 28 trims). Collapse to one canonical model per slug so
     counts, filters, charts and CSV exports reflect the real 1,530 ratings
     instead of inflating them roughly fourfold. */
  const TOW_MODELS = (() => {
    const by = new Map();
    const rank = (c) => (c.current ? 2 : 0) + (c.main ? 1 : 0);
    CARS.forEach((c) => {
      if (!c.towingTrims || !c.towingTrims.length) return;
      const cur = by.get(c.slug);
      if (!cur || rank(c) > rank(cur)) by.set(c.slug, c);
    });
    return Array.from(by.values());
  })();
  const TOW_TRIMS = TOW_MODELS.flatMap((c) => c.towingTrims.map((x) => ({ car: c, ...x })));
  const towLabel = (c) => c.name + (c.years ? ' · ' + c.years : '');

  function seed() {
    reindex();
    if (!state.compare.keys.length) {
      state.compare.keys = [firstCar('Honda', 'Accord').key, firstCar('Toyota', 'Camry').key];
    }
    if (!state.garage.carKey || !getCar(state.garage.carKey)) state.garage.carKey = firstCar('Acura', 'ADX').key;
    if (!state.cost.picks.length) {
      const f = firstCar('Ford', 'F-150');
      state.cost.picks = [{ key: f.key, vi: 0 }];
    }
  }

  /* ---------------- UI primitives ---------------- */
  function toast(msg, kind = '') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 250); }, 2800);
  }
  function icon(id, cls = 'ico') { return `<svg class="${cls}"><use href="#${id}"/></svg>`; }
  function tag(text, cls = '') { return `<span class="tag ${cls}">${esc(text)}</span>`; }

  function openModal(title, body) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = body;
    $('#modal-overlay').hidden = false;
  }
  function closeModal() { $('#modal-overlay').hidden = true; }

  function openDrawer(c) {
    if (!c) return;
    $('#drawer-title').textContent = disp(c);
    const specs = [
      ['Length', fmtLen(c.L)], ['Width', fmtLen(c.W)], ['Height', fmtLen(c.H)],
      ['Wheelbase', fmtLen(c.WB)], ['Ground clearance', fmtLen(c.GC)],
      ['Cargo', c.cargo == null ? '—' : c.cargo.toFixed(1) + ' cu ft'],
      ['Starting price', money(c.msrp ?? c.fromPrice)], ['Horsepower', c.hp == null ? '—' : int(c.hp) + ' hp'],
      ['Seats', c.seats || '—'], ['Max towing', c.tow == null ? '—' : int(c.tow) + ' lb'],
    ];
    if (c.widthMirror) specs.splice(3, 0, ['Width w/ mirrors', fmtLen(c.widthMirror)]);

    // Straight-on shots: the source publishes side, front and rear artwork.
    // Show whichever exist and let the reader switch without leaving the drawer.
    const shots = [
      { label: 'Side', src: c.sideImg, note: c.artApprox ? `Illustration is from the ${c.artFrom} generation — the current model has no published side artwork. Dimensions shown are for this exact vehicle.` : (!c.sideImg ? 'Schematic illustration — no published artwork for this model. Dimensions shown are exact.' : '') },
      { label: 'Front', src: c.frontImg, note: 'Straight-on front photograph.' },
      { label: 'Rear', src: c.rearImg, note: c.rearApprox ? 'Rear photograph is from the closest generation of this model.' : 'Straight-on rear photograph.' },
    ].filter((s) => s.src);
    const first = shots[0];
    const shotTabs = shots.length > 1
      ? `<div class="shot-tabs">${shots.map((s, i) => `<button class="pill sm ${i === 0 ? 'active' : ''}" data-action="drawer-shot" data-src="${esc(s.src)}" data-note="${esc(s.note)}">${s.label}</button>`).join('')}</div>`
      : '';
    const img = first
      ? `<img id="drawer-shot-img" src="${esc(first.src)}" alt="${esc(disp(c))}" style="width:100%;max-height:170px;object-fit:contain">`
      : silhouette('100%', 130, '#8b7bff', c);
    const artNote = `<div class="note" style="margin-top:8px" id="drawer-shot-note">${first ? first.note : ''}</div>`;
    const variants = c.variants.length ? c.variants.map((v) =>
      `<div class="row" style="justify-content:space-between;padding:7px 0;border-bottom:1px solid var(--line)">
        <span>${tag(v.type, v.type === 'ev' ? 'g' : v.type === 'phev' ? 'b' : 'v')}</span>
        <span class="mono small">${v.mpg ? v.mpg + ' mpg' : (v.kwh100 ? v.kwh100.toFixed(1) + ' kWh/100mi' : '—')}${v.rangeMi ? ' · ' + v.rangeMi + ' mi' : ''}</span>
      </div>`).join('') : `<div class="note">No EPA efficiency data for this generation.</div>`;
    const towRows = c.towingTrims.slice().sort((a, b) => b.lbs - a.lbs).map((t) =>
      `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)"><span class="small" style="flex:1">${esc(t.trim)}</span><b class="mono small">${int(t.lbs)} lb</b></div>`).join('');
    $('#drawer-body').innerHTML = `
      <div class="card pad-0" style="margin-bottom:14px;padding:12px">${shotTabs}${img}${artNote}</div>
      <div class="row" style="margin-bottom:12px">
        <button class="btn primary sm" data-action="add-to-compare" data-key="${esc(c.key)}">${icon('i-plus')} Compare</button>
        <button class="btn sm" data-action="garage-check" data-key="${esc(c.key)}">${icon('i-garage')} Garage fit</button>
        <button class="btn sm" data-action="cost-check" data-key="${esc(c.key)}">${icon('i-cost')} Running cost</button>
        <button class="btn sm" data-action="fav" data-key="${esc(c.key)}">${icon('i-star')} ${state.favorites.includes(c.key) ? 'Unstar' : 'Star'}</button>
      </div>
      <div style="font-size:11px;color:var(--muted);margin-bottom:10px">${esc(c.years)} · ${esc(c.variant || c.body || c.group)} · ${esc(c.make)} ${c.current ? tag('current', 'g') : ''}</div>
      <h4 style="margin:16px 0 9px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">Dimensions &amp; specs (${state.units})</h4>
      <div class="spec-list">${specs.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
      <h4 style="margin:18px 0 9px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">Powertrains (${c.variants.length})</h4>
      ${variants}
      ${c.towingTrims.length ? `<h4 style="margin:18px 0 9px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)">Tow ratings · ${c.towingYear} (${c.towingTrims.length} trims)</h4><div style="max-height:260px;overflow-y:auto;padding-right:4px">${towRows}</div>` : ''}
      ${c.custom ? `<div class="form-actions"><button class="btn sm" data-action="edit-custom" data-key="${esc(c.key)}">Edit</button><button class="btn sm danger" data-action="delete-custom" data-key="${esc(c.key)}">Delete custom vehicle</button></div>` : ''}
      <div class="note" style="margin-top:16px">Numbers are exact published figures; illustrations are approximate and scaled by length.</div>`;
    $('#drawer').hidden = false;
    $('#drawer-backdrop').hidden = false;
  }
  function closeDrawer() { $('#drawer').hidden = true; $('#drawer-backdrop').hidden = true; }

  /* Body-aware vector fallback for the few cars the source site has no photo of.
     Kept deliberately schematic so it never pretends to be the real vehicle. */
  function silhouette(w, h, color, c) {
    const tall = !!(c && c.H && c.L && c.H / c.L > 0.36);
    const ry = tall ? 11 : 19;          // roof line
    const hy = tall ? 31 : 38;          // bonnet / boot line
    const wx = tall ? 52 : 64;          // windscreen base
    const rx = tall ? 146 : 136;        // rear screen base
    const body = `M4 ${hy} L12 ${hy} L${wx} ${ry} Q${wx + 5} ${ry - 3} ${wx + 12} ${ry - 3} L${rx - 10} ${ry - 3} Q${rx - 2} ${ry - 3} ${rx + 4} ${ry} L188 ${hy} L196 ${hy} Q198 ${hy} 198 ${hy + 5} L198 51 L4 51 Z`;
    const glass = `M${wx + 9} ${ry + 4} L${rx - 9} ${ry + 4} L${rx - 1} ${hy - 4} L${wx + 3} ${hy - 4} Z`;
    return `<svg viewBox="0 0 200 70" width="${w}" height="${h}" preserveAspectRatio="none" style="display:block" aria-hidden="true">
      <path d="${body}" style="fill:${color};fill-opacity:.20;stroke:${color};stroke-width:1.5;stroke-linejoin:round"/>
      <path d="${glass}" style="fill:var(--bg-2);fill-opacity:.65;stroke:${color};stroke-opacity:.7;stroke-width:1"/>
      <path d="M${Math.round((wx + rx) / 2)} ${ry + 4} v${hy - ry - 8}" style="stroke:${color};stroke-opacity:.6;stroke-width:1"/>
      <circle cx="47" cy="52" r="10" style="fill:var(--bg-2);stroke:${color};stroke-width:1.8"/>
      <circle cx="47" cy="52" r="4" style="fill:${color};fill-opacity:.35"/>
      <circle cx="157" cy="52" r="10" style="fill:var(--bg-2);stroke:${color};stroke-width:1.8"/>
      <circle cx="157" cy="52" r="4" style="fill:${color};fill-opacity:.35"/>
    </svg>`;
  }
  function carThumb(c, maxH = 82) {
    if (c.sideImg) return `<img src="${esc(c.sideImg)}" alt="${esc(disp(c))}" style="max-height:${maxH}px" onerror="this.style.display='none';this.nextElementSibling.style.display='block'"><span style="display:none">${silhouette(220, maxH, '#8b7bff', c)}</span>`;
    return silhouette(220, maxH, '#8b7bff', c);
  }

  /* True-scale bar: width is proportional to length, height follows the
     artwork's own aspect ratio. Previously every photo was forced into a
     62 px strip with object-fit:fill, which squashed cars into striped blobs. */
  const SCALE_CAP = 420; // longest car occupies at most this many pixels
  function scaleBarHTML(c, fraction, color) {
    const p = clamp(fraction * 100, 0.8, 100);
    const ar = c && c.sideW && c.sideH ? clamp(c.sideW / c.sideH, 1.9, 3.8) : 2.7;
    const width = `min(${p.toFixed(2)}%, ${(p * SCALE_CAP / 100).toFixed(2)}px)`;
    const art = c && c.sideImg
      ? `<img src="${esc(c.sideImg)}" alt="${esc(disp(c))}">`
      : silhouette('100%', '100%', color, c);
    const flag = c && !c.sideImg ? '<span class="art-flag">illustration</span>' : '';
    return `<div class="scale-bar" style="width:${width};aspect-ratio:${ar.toFixed(3)};border-color:${color}">
      ${art}${flag}<span class="scale-num">${fmtLen(c.Lx || c.L)}</span></div>`;
  }
  function scaleGridHTML() { return '<div class="scale-grid" aria-hidden="true"></div>'; }

  /* ---------------- car picker ---------------- */
  function pickerHTML(current, kind, arg, placeholder) {
    return `<div class="car-picker" data-picker="${kind}" data-arg="${esc(arg == null ? '' : arg)}">
      <input class="car-picker-input" type="text" autocomplete="off" spellcheck="false"
        placeholder="${esc(placeholder || 'Search make or model…')}" value="${esc(current ? carLabel(current) : '')}">
      <div class="picker-list" hidden></div>
    </div>`;
  }
  function pickerMatches(q) {
    const s = q.trim().toLowerCase();
    let list = allCars();
    if (s) list = list.filter((c) => searchText(c).includes(s));
    else list = list.slice().sort((a, b) => (state.favorites.includes(b.key) ? 1 : 0) - (state.favorites.includes(a.key) ? 1 : 0));
    return list.slice(0, 60);
  }
  function showPicker(box, q) {
    const list = $('.picker-list', box);
    const ms = pickerMatches(q);
    list.innerHTML = ms.length ? ms.map((c) =>
      `<div class="picker-opt" data-key="${esc(c.key)}">
        ${state.favorites.includes(c.key) ? `<span class="pstar">★</span>` : ''}
        <span class="pn">${esc(disp(c))}</span><span class="py">${esc(c.years)}</span>
      </div>`).join('') + `<div class="picker-opt" data-key="__custom__" style="color:var(--violet-2);font-weight:700">${icon('i-plus')} Add a custom vehicle…</div>`
      : `<div class="picker-empty">No vehicle matches “${esc(q)}”</div>`;
    list.hidden = false;
  }
  function handlePick(kind, arg, key) {
    if (key === '__custom__') { customCarModal(); return; }
    const c = getCar(key); if (!c) return;
    if (kind === 'compare') {
      state.compare.keys[Number(arg)] = key; save(); render();
    } else if (kind === 'garage') {
      state.garage.carKey = key; save(); render();
    } else if (kind === 'cost') {
      state.cost.picks.push({ key, vi: 0 });
      if (state.cost.picks.length > 5) state.cost.picks.shift();
      save(); render();
    } else if (kind === 'addcompare') {
      if (!state.compare.keys.includes(key)) state.compare.keys.push(key);
      state.compare.keys = state.compare.keys.slice(0, 6);
      save(); navigate('compare');
    } else if (kind === 'library') {
      openDrawer(c);
    }
  }

  /* ---------------- math: garage ---------------- */
  function garageCalc(car, g) {
    const L = car.Lx ?? car.L, W = car.Wx ?? car.W, H = car.Hx ?? car.H;
    const mirrors = W + g.mirrorIn;
    const height = H + (g.roofBox ? g.roofIn : 0);
    const n = clamp(g.nCars || 1, 1, 3);
    const P = g.dims;
    const checks = [
      { key: 'depth', title: 'Length / walking room', spare: P.depthIn - L,
        good: g.walkIn, tight: 12,
        desc: `About ${fmtLen(g.walkIn)} in front/behind lets you walk past the car.` },
      { key: 'width', title: 'Room to open the doors', spare: (P.widthIn - mirrors * n) / 2,
        good: g.swingIn, tight: 12,
        desc: `Per side, with ${n} vehicle${n > 1 ? 's' : ''} parked and mirrors unfolded (+${fmtLen(g.mirrorIn)}). About ${fmtLen(g.swingIn)} opens a front door enough to get out.` },
      { key: 'doorWidth', title: 'Through the door opening', spare: P.doorWidthIn - mirrors,
        good: 12, tight: 4,
        desc: 'Includes estimated mirror width over the published body width.' },
      { key: 'doorHeight', title: 'Under the garage door', spare: P.doorHeightIn - height,
        good: 6, tight: 2,
        desc: (g.roofBox ? `Includes a ${fmtLen(g.roofIn)} roof box / bike rack. ` : '') + 'Tallest trim, including roof rails where the maker counts them.' },
    ];
    checks.forEach((c) => {
      c.verdict = c.spare >= c.good ? 'ok' : c.spare >= c.tight ? 'tight' : c.spare >= 0 ? 'no' : 'no';
      if (c.spare >= c.good) c.verdict = 'ok';
      else if (c.spare >= c.tight) c.verdict = 'tight';
      else c.verdict = 'no';
    });
    const rank = { ok: 0, tight: 1, no: 2 };
    const overall = checks.reduce((w, c) => rank[c.verdict] > rank[w] ? c.verdict : w, 'ok');
    return { checks, overall, L, W, H, mirrors, height, n };
  }
  function verdictMark(v) { return v === 'ok' ? 'i-check' : v === 'tight' ? 'i-info' : 'i-close'; }
  function verdictText(v) { return v === 'ok' ? 'Yes, it fits' : v === 'tight' ? 'Tight but possible' : "It doesn't fit"; }

  function sideViewSvg(car, g, R) {
    const W = 900, H = 300, padX = 45, ground = 240;
    const scale = (W - padX * 2) / g.dims.depthIn;
    const carW = R.L * scale;
    const carH = clamp(R.H * scale, 34, 150);
    const doorH = clamp(g.dims.doorHeightIn * scale, 40, 190);
    return `<svg viewBox="0 0 ${W} ${H}" class="fit-svg">
      <rect x="${padX}" y="${ground - doorH}" width="${W - padX * 2}" height="${doorH}" rx="6" style="fill:var(--surface-2);stroke:var(--line-2);stroke-width:2"/>
      <line x1="${padX}" y1="${ground}" x2="${W - padX}" y2="${ground}" style="stroke:var(--line-2);stroke-width:2"/>
      <g>
        <rect x="${padX + 8}" y="${ground - carH}" width="${carW - 16}" height="${carH}" rx="${carH * .18}" style="fill:rgba(112,96,245,.3);stroke:var(--violet);stroke-width:2"/>
        <path d="M${padX + 8 + carW * .18} ${ground - carH} Q${padX + 8 + carW * .32} ${ground - carH * 1.55} ${padX + 8 + carW * .5} ${ground - carH * 1.55} L${padX + 8 + carW * .72} ${ground - carH * 1.55} Q${padX + 8 + carW * .84} ${ground - carH * 1.5} ${padX + 8 + carW * .88} ${ground - carH} Z" style="fill:rgba(112,96,245,.22);stroke:var(--violet);stroke-width:1.5"/>
        <circle cx="${padX + 8 + carW * .22}" cy="${ground}" r="${Math.min(15, carH * .22)}" style="fill:var(--bg-2);stroke:var(--violet);stroke-width:2"/>
        <circle cx="${padX + 8 + carW * .78}" cy="${ground}" r="${Math.min(15, carH * .22)}" style="fill:var(--bg-2);stroke:var(--violet);stroke-width:2"/>
      </g>
      ${arrow(padX, W - padX, 265, 'var(--muted)', 'Inside depth ' + fmtLen(g.dims.depthIn))}
      ${arrow(padX + 8, padX + 8 + carW, 52, 'var(--violet)', fmtLen(R.L))}
      <text x="${W / 2}" y="${H - 8}" text-anchor="middle" style="fill:var(--muted);font:12px var(--font)">${fmtLen(Math.max(0, g.dims.depthIn - R.L))} to spare in depth</text>
    </svg>`;
  }
  function frontViewSvg(car, g, R) {
    const W = 900, H = 300, ground = 250, cx = W / 2;
    const scale = Math.min(2.6, 620 / Math.max(g.dims.doorWidthIn, R.mirrors));
    const doorW = g.dims.doorWidthIn * scale, doorH = g.dims.doorHeightIn * scale;
    const carW = R.W * scale, carMW = R.mirrors * scale, carH = R.H * scale;
    const boxH = g.roofBox ? g.roofIn * scale : 0;
    return `<svg viewBox="0 0 ${W} ${H}" class="fit-svg">
      <rect x="${cx - doorW / 2}" y="${ground - doorH}" width="${doorW}" height="${doorH}" rx="6" style="fill:var(--surface-2);stroke:var(--line-2);stroke-width:2"/>
      <line x1="40" y1="${ground}" x2="${W - 40}" y2="${ground}" style="stroke:var(--line-2);stroke-width:2"/>
      <g>
        <rect x="${cx - carW / 2}" y="${ground - carH - boxH}" width="${carW}" height="${carH + boxH}" rx="${carW * .12}" style="fill:rgba(112,96,245,.3);stroke:var(--violet);stroke-width:2"/>
        ${g.roofBox ? `<rect x="${cx - carW * .35}" y="${ground - carH - boxH - 2}" width="${carW * .7}" height="${boxH}" rx="7" style="fill:rgba(194,59,208,.3);stroke:var(--magenta);stroke-width:1.6"/>` : ''}
        <rect x="${cx - carMW / 2}" y="${ground - carH * .72}" width="${carMW}" height="10" rx="4" style="fill:var(--blue);opacity:.75"/>
        <rect x="${cx - carW * .34}" y="${ground - carH * .9}" width="${carW * .68}" height="${carH * .3}" rx="5" style="fill:rgba(255,255,255,.12);stroke:var(--violet);stroke-width:1.2"/>
      </g>
      ${arrow(cx - doorW / 2, cx + doorW / 2, 30, 'var(--muted)', 'Door opening ' + fmtLen(g.dims.doorWidthIn))}
      ${arrow(cx - carMW / 2, cx + carMW / 2, 278, 'var(--blue)', 'With mirrors ' + fmtLen(R.mirrors))}
      <text x="${W - 40}" y="${ground - doorH - 10}" text-anchor="end" style="fill:var(--muted);font:12px var(--font)">Clearance under door: ${fmtLen(Math.max(0, g.dims.doorHeightIn - R.height))}</text>
    </svg>`;
  }
  function arrow(x1, x2, y, color, label) {
    return `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" style="stroke:${color};stroke-width:1.4;stroke-dasharray:4 4"/>
      <line x1="${x1}" y1="${y - 5}" x2="${x1}" y2="${y + 5}" style="stroke:${color};stroke-width:1.4"/>
      <line x1="${x2}" y1="${y - 5}" x2="${x2}" y2="${y + 5}" style="stroke:${color};stroke-width:1.4"/>
      <text x="${(x1 + x2) / 2}" y="${y - 8}" text-anchor="middle" style="fill:${color};font:12px var(--font)">${esc(label)}</text>`;
  }

  /* ---------------- math: cost ---------------- */
  function currentPrices() {
    if (!state.cost.custom) {
      const st = state.cost.state === 'US' ? META.usAverage : STATES.find((s) => s.code === state.cost.state);
      return { gas: st.gas, premium: st.premium, diesel: st.diesel, elecCents: st.elecCents };
    }
    return { ...state.cost.prices };
  }
  function yearlyCost(v, p, miles) {
    const el = p.elecCents / 100;
    if (!v) return null;
    if (v.type === 'ev' && v.kwh100) return miles * (v.kwh100 / 100) * el;
    if (v.type === 'phev' && v.mpg && v.kwh100) {
      const uf = v.uf == null ? 0.5 : v.uf;
      return miles * (uf * (v.kwh100 / 100) * el + (1 - uf) * (1 / v.mpg) * (v.premium ? p.premium : p.gas));
    }
    if (!v.mpg) return null;
    const fuel = v.type === 'diesel' ? p.diesel : (v.premium ? p.premium : p.gas);
    return (miles / v.mpg) * fuel;
  }
  const TYPE_LABEL = { gas: 'Gas', hybrid: 'Hybrid', ev: 'Electric', phev: 'Plug-in hybrid', diesel: 'Diesel' };

  /* ---------------- charts ---------------- */
  function hbars(items, fmt) {
    const max = Math.max(1, ...items.map((i) => i.value));
    return items.map((i) => `<div class="hbar">
      <div class="hl" title="${esc(i.label)}">${esc(i.label)}</div>
      <div class="ht"><div class="hf" style="width:${(i.value / max * 100).toFixed(1)}%;${i.color ? 'background:' + i.color : ''}"></div></div>
      <div class="hv">${fmt ? fmt(i.value) : int(i.value)}</div>
    </div>`).join('');
  }
  function lineChart(series, labels, fmtY) {
    const W = 680, H = 230, L = 58, R = 16, T = 16, B = 34;
    const max = Math.max(1, ...series.flatMap((s) => s.values)) * 1.12;
    const xs = (i) => L + i * (W - L - R) / Math.max(1, labels.length - 1);
    const ys = (v) => H - B - (v / max) * (H - T - B);
    let out = `<svg viewBox="0 0 ${W} ${H}">`;
    for (let i = 0; i <= 4; i++) {
      const y = T + i * (H - T - B) / 4;
      out += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" style="stroke:var(--line);stroke-width:1"/>
        <text x="${L - 8}" y="${y + 4}" text-anchor="end" style="fill:var(--muted);font:10px var(--mono)">${fmtY ? fmtY(max * (1 - i / 4)) : Math.round(max * (1 - i / 4))}</text>`;
    }
    labels.forEach((l, i) => { out += `<text x="${xs(i)}" y="${H - 10}" text-anchor="middle" style="fill:var(--muted);font:10px var(--font)">${esc(l)}</text>`; });
    series.forEach((s) => {
      out += `<polyline points="${s.values.map((v, i) => xs(i) + ',' + ys(v)).join(' ')}" style="fill:none;stroke:${s.color};stroke-width:2.5;stroke-linejoin:round"/>`;
      s.values.forEach((v, i) => { out += `<circle cx="${xs(i)}" cy="${ys(v)}" r="3.2" style="fill:${s.color}"/>`; });
    });
    return out + '</svg>';
  }
  function donut(segs) {
    const total = sum(segs.map((s) => s.value)) || 1;
    const r = 62, c = 2 * Math.PI * r; let off = 0;
    let circles = segs.map((s) => {
      const len = s.value / total * c;
      const el = `<circle cx="90" cy="90" r="${r}" style="fill:none;stroke:${s.color};stroke-width:20;stroke-dasharray:${len} ${c - len};stroke-dashoffset:${-off};transform:rotate(-90 90 90)"/>`;
      off += len; return el;
    }).join('');
    return `<svg viewBox="0 0 180 180" style="width:180px;height:180px;flex:none">${circles}
      <text x="90" y="86" text-anchor="middle" style="fill:var(--ink);font:700 22px var(--font)">${int(total)}</text>
      <text x="90" y="104" text-anchor="middle" style="fill:var(--muted);font:10px var(--font)">VARIANTS</text></svg>`;
  }

  /* ---------------- navigation ---------------- */
  const NAV = [
    { id: 'dashboard', label: 'Dashboard', icon: 'i-home', sub: 'Overview' },
    { id: 'compare', label: 'Compare sizes', icon: 'i-compare', sub: 'Multi-car true-scale comparison' },
    { id: 'garage', label: 'Garage fit', icon: 'i-garage', sub: 'Will it fit?' },
    { id: 'cost', label: 'Cost to drive', icon: 'i-cost', sub: 'Gas · Hybrid · EV by state' },
    { id: 'towing', label: 'Towing', icon: 'i-tow', sub: 'Trim-level tow ratings' },
    { id: 'library', label: 'Car library', icon: 'i-library', sub: 'All vehicles & custom cars' },
    { id: 'insights', label: 'Insights', icon: 'i-chart', sub: 'Charts & rankings' },
  ];
  const NAV2 = [
    { id: 'saved', label: 'Saved workspace', icon: 'i-star', sub: 'Favorites & saved setups' },
    { id: 'settings', label: 'Settings', icon: 'i-settings', sub: 'Preferences & data' },
  ];
  function navItem(n) {
    const badge = n.id === 'saved' && (state.favorites.length + state.savedComparisons.length + state.garageProfiles.length + state.customCars.length)
      ? `<span class="badge">${state.favorites.length + state.savedComparisons.length + state.garageProfiles.length + state.customCars.length}</span>` : '';
    return `<button class="nav-item ${state.view === n.id ? 'active' : ''}" data-action="goto" data-view="${n.id}">${icon(n.icon)}<span>${n.label}</span>${badge}</button>`;
  }
  function updateNav() {
    $('#nav').innerHTML = NAV.map(navItem).join('');
    $('#nav2').innerHTML = NAV2.map(navItem).join('');
    const n = NAV.concat(NAV2).find((x) => x.id === state.view) || NAV[0];
    $('#crumb-section').textContent = n.label;
    $('#crumb-sub').textContent = n.sub;
  }
  function navigate(id) {
    state.view = id; save(); render();
    $('#view-scroll').scrollTop = 0;
  }
  function render() {
    const v = V[state.view] || V.dashboard;
    const el = $('#view');
    el.innerHTML = v.html();
    updateNav();
    $$('#unit-switch button').forEach((b) => b.classList.toggle('active', b.dataset.u === state.units));
    $('#tb-units').textContent = state.units;
    if (v.mount) v.mount(el);
  }
  function refresh() { save(); render(); }

  /* ============================================================
     VIEWS
     ============================================================ */
  const V = {};

  /* ---------- Dashboard ---------- */
  V.dashboard = {
    html() {
      const cnt = META.counts;
      const longest = CARS.filter((c) => c.Lx).sort((a, b) => b.Lx - a.Lx).slice(0, 6);
      const groups = {};
      CARS.forEach((c) => { groups[c.group] = (groups[c.group] || 0) + 1; });
      const quick = [
        ['compare', 'i-compare', 'Compare sizes', 'Up to 6 vehicles at true scale with a full difference table.'],
        ['garage', 'i-garage', 'Garage fit', 'Custom garage dimensions, door swing, mirrors, roof box and multi-car parking.'],
        ['cost', 'i-cost', 'Cost to drive', 'Any powertrain, any state, custom prices and 5-year projections.'],
        ['towing', 'i-tow', 'Towing', 'Search 1,530 trim-level tow ratings and check your load.'],
      ];
      const rav = firstCar('Toyota', 'RAV4'), f150 = firstCar('Ford', 'F-150');
      const maxL = Math.max(rav.Lx, f150.Lx);
      return `
      <div class="hero">
        <div>
          <div class="eyebrow" style="color:rgba(255,255,255,.8)">Carfitin · v3.0</div>
          <h1>Compare. Overlay.<br>Will it fit?</h1>
          <p>Exact car dimensions, true-scale overlays, garage fit and the real cost to drive — now completely offline and with no limits.</p>
          <div class="hero-actions">
            <button class="btn solid" data-action="goto" data-view="compare">${icon('i-compare')} Compare two cars</button>
            <button class="btn" data-action="goto" data-view="garage">${icon('i-garage')} Check my garage</button>
            <button class="btn" data-action="goto" data-view="library">${icon('i-library')} Browse ${cnt.cars} cars</button>
          </div>
        </div>
        <div class="hero-badge"><b>${cnt.cars}</b>vehicles in the local database</div>
      </div>

      <div class="grid g4" style="margin-top:16px">
        <div class="stat"><div class="k">Vehicles</div><div class="v">${cnt.cars}</div><div class="d">${cnt.makes} makes · ${new Set(CARS.map(c=>c.body)).size} body styles</div></div>
        <div class="stat"><div class="k">Powertrains</div><div class="v">${cnt.powertrains}</div><div class="d">Gas, hybrid, PHEV, EV, diesel</div></div>
        <div class="stat"><div class="k">Tow ratings</div><div class="v">${cnt.towingTrims}</div><div class="d">Across ${cnt.towingModels} models</div></div>
        <div class="stat"><div class="k">Fuel markets</div><div class="v">${cnt.states}</div><div class="d">US states + national average</div></div>
      </div>

      <div class="grid g4" style="margin-top:16px">
        ${quick.map(([id, ic, t, d]) => `<button class="quick" data-action="goto" data-view="${id}">
          <span class="qi">${icon(ic)}</span><strong>${t}</strong><span>${d}</span>
          <span class="go">Open tool ${icon('i-arrow')}</span></button>`).join('')}
      </div>

      <div class="grid g-2-1" style="margin-top:16px">
        <div class="card">
          <div class="card-head"><h2>Featured comparison</h2><span class="sub">To scale by length, front bumpers aligned</span>
            <div class="right"><button class="btn sm" data-action="load-featured">Open in Compare</button></div></div>
          ${[[rav, '#8b7bff'], [f150, '#4d8dff']].map(([c, col]) => `
            <div class="scale-row"><div class="scale-label"><b>${esc(disp(c))}</b><span>${esc(c.years)} · ${fmtLen(c.Lx)} long</span></div>
            <div class="scale-track">${scaleGridHTML()}${scaleBarHTML(c, c.Lx / maxL, col)}</div></div>`).join('')}
          <div class="scale-axis"><div></div><div class="scale-ticks"><span>0</span><span>${fmtLen(maxL / 2)}</span><span>${fmtLen(maxL)}</span></div></div>
          <div class="svg-caption">${esc(disp(f150))} is ${fmtLen(f150.Lx - rav.Lx)} longer than the ${esc(disp(rav))}. Figures are exact published lengths; artwork is scaled uniformly and is illustrative only.${(rav.artApprox || f150.artApprox) ? ' A representative image is used where the current generation has no published artwork.' : ''}</div>
        </div>
        <div class="card">
          <div class="card-head"><h2>Database coverage</h2></div>
          ${hbars(Object.entries(groups).sort((a,b)=>b[1]-a[1]).map(([k,v])=>({label:k,value:v})), (v)=>v+' cars')}
          <div class="divider"></div>
          <div class="note">All figures are stored on your machine. No account, no network, no usage limits.</div>
        </div>
      </div>

      <div class="grid g2" style="margin-top:16px">
        <div class="card">
          <div class="card-head"><h2>Longest vehicles</h2><div class="right"><button class="btn sm" data-action="goto" data-view="insights">More insights</button></div></div>
          ${longest.map((c,i)=>`<div class="rank-row"><span class="rk">${i+1}</span>
            <span class="rn" data-action="open-car" data-key="${esc(c.key)}" style="cursor:pointer">${esc(disp(c))} <span class="muted small">· ${esc(c.years)}</span></span>
            <span class="rv">${fmtLen(c.Lx)}</span>
            <button class="icon-btn" data-action="open-car" data-key="${esc(c.key)}" title="Details">${icon('i-chevron')}</button></div>`).join('')}
        </div>
        <div class="card">
          <div class="card-head"><h2>Your workspace</h2></div>
          <div class="grid g2" style="gap:10px">
            <div class="stat"><div class="k">Favorites</div><div class="v">${state.favorites.length}</div></div>
            <div class="stat"><div class="k">Custom cars</div><div class="v">${state.customCars.length}</div></div>
            <div class="stat"><div class="k">Saved comparisons</div><div class="v">${state.savedComparisons.length}</div></div>
            <div class="stat"><div class="k">Garage profiles</div><div class="v">${state.garageProfiles.length}</div></div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn primary sm" data-action="goto" data-view="saved">${icon('i-star')} Open saved workspace</button>
            <button class="btn sm" data-action="custom-new">${icon('i-plus')} Add custom vehicle</button>
            <button class="btn sm" data-action="goto" data-view="settings">${icon('i-settings')} Preferences</button>
          </div>
        </div>
      </div>`;
    },
    mount() {},
  };

  /* ---------- Compare ---------- */
  V.compare = {
    html() {
      const keys = state.compare.keys.slice(0, 6);
      const cars = keys.map(getCar).filter(Boolean);
      const maxL = Math.max(1, ...cars.map((c) => c.Lx || c.L || 0));
      const rows = [
        ['Length', 'L', 1], ['Width', 'W', 1], ['Height', 'H', 1], ['Wheelbase', 'WB', 1],
        ['Ground clearance', 'GC', 1], ['Cargo space', 'cargo', 2], ['Starting price', 'msrp', 3],
        ['Horsepower', 'hp', 4], ['Max towing', 'tow', 5], ['Seats', 'seats', 6],
      ];
      const cell = (c, f, type) => {
        const v = c[f];
        if (v == null) return '—';
        if (type === 1) return fmtLen(v);
        if (type === 2) return v.toFixed(1) + ' cu ft';
        if (type === 3) return money(v);
        if (type === 5) return int(v) + ' lb';
        if (type === 4) return int(v) + ' hp';
        return int(v);
      };
      return `
      <div class="page-head"><div><div class="eyebrow">Tool 01</div><h1 class="section-title">Compare car sizes</h1>
        <p class="section-sub">Up to 6 vehicles at once. True scale by length, front bumpers aligned, with every difference in ${state.units}. No two-car limit.</p></div>
        <div class="right">
          <button class="btn sm" data-action="cmp-swap">${icon('i-swap')} Reverse</button>
          <button class="btn sm ${state.compare.overlay ? 'primary' : ''}" data-action="cmp-overlay">${icon('i-compare')} ${state.compare.overlay ? 'Overlay on' : 'Overlay off'}</button>
          <button class="btn sm" data-action="cmp-save">${icon('i-star')} Save comparison</button>
          <button class="btn sm" data-action="cmp-add" ${cars.length >= 6 ? 'disabled' : ''}>${icon('i-plus')} Add car</button>
        </div></div>

      <div class="grid g3" style="margin-bottom:16px">
        ${cars.map((c, i) => `<div class="car-slot">
          <div class="slot-top"><span class="slot-index" style="background:${COLORS[i % COLORS.length]}">${i + 1}</span>
            <span class="slot-name">${esc(disp(c))}</span>
            <button class="icon-btn slot-rm" data-action="cmp-remove" data-i="${i}" title="Remove">${icon('i-close')}</button></div>
          ${pickerHTML(c, 'compare', i, 'Replace vehicle…')}
          <div class="mini-spec"><span>L <b>${fmtLen(c.L)}</b></span><span>W <b>${fmtLen(c.W)}</b></span><span>H <b>${fmtLen(c.H)}</b></span><span>${c.custom ? tag('custom','v') : esc(c.years)}</span></div>
        </div>`).join('')}
        ${cars.length < 6 ? `<button class="quick" data-action="cmp-add" style="align-items:center;justify-content:center;border-style:dashed">
          <span class="qi">${icon('i-plus')}</span><strong>Add another vehicle</strong><span>Compare up to 6 cars side by side</span></button>` : ''}
      </div>

      <div class="grid ${state.compare.overlay ? 'g-1-2' : ''}">
        <div class="scale-stage ${state.compare.overlay ? '' : ''}">
          <div class="card-head"><h2>${state.compare.overlay ? 'True-scale rows' : 'True-scale comparison'}</h2><span class="sub">Length-driven, front bumpers aligned</span></div>
          ${cars.map((c, i) => `<div class="scale-row">
            <div class="scale-label"><b style="color:${COLORS[i%COLORS.length]}">${esc(disp(c))}</b><span>${esc(c.years)} · ${fmtLen(c.H)} tall</span></div>
            <div class="scale-track">${scaleGridHTML()}${scaleBarHTML(c, (c.Lx||c.L) / maxL, COLORS[i%COLORS.length])}</div>
          </div>`).join('')}
          <div class="scale-axis"><div></div><div class="scale-ticks"><span>0</span><span>${fmtLen(maxL/4)}</span><span>${fmtLen(maxL/2)}</span><span>${fmtLen(maxL*3/4)}</span><span>${fmtLen(maxL)}</span></div></div>
          <div class="svg-caption">Numbers are exact published lengths. Photos are scaled uniformly (never stretched); a schematic illustration is used for models without published artwork.</div>
        </div>
        ${state.compare.overlay ? `<div class="card">
          <div class="card-head"><h2>Blueprint overlay</h2><span class="sub">All vehicles stacked at the same bumper line</span></div>
          <div class="overlay-stage">
            ${cars.map((c,i)=>`<div class="overlay-car" style="top:${28 + i * (cars.length > 4 ? 30 : 42)}px;width:${((c.Lx||c.L)/maxL*94).toFixed(1)}%;color:${COLORS[i%COLORS.length]}">
              ${silhouette('100%', 52, COLORS[i%COLORS.length], c)}</div>`).join('')}
            <div style="position:absolute;left:0;top:0;bottom:0;border-left:2px dashed var(--magenta)"></div>
          </div>
          <div class="overlay-legend">${cars.map((c,i)=>`<span><i style="background:${COLORS[i%COLORS.length]}"></i>${esc(disp(c))} · ${fmtLen(c.Lx||c.L)}</span>`).join('')}</div>
          <div class="note" style="margin-top:12px">Overlay uses a consistent silhouette so overlapping shapes stay readable. Exact numbers are in the table below.</div>
        </div>` : ''}
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head"><h2>Front &amp; rear views</h2><span class="sub">Straight-on photographs · ${cars.filter(c=>c.frontImg||c.rearImg).length} of ${cars.length} cars covered</span></div>
        <div class="shot-grid">
          ${cars.map((c, i) => `<div class="shot-col">
            <div class="shot-name" style="color:${COLORS[i % COLORS.length]}">${esc(disp(c))}</div>
            <div class="shot-pair">
              ${c.frontImg ? `<figure><img src="${esc(c.frontImg)}" alt="${esc(disp(c))} front"><figcaption>Front</figcaption></figure>` : ''}
              ${c.rearImg ? `<figure><img src="${esc(c.rearImg)}" alt="${esc(disp(c))} rear"><figcaption>Rear</figcaption></figure>` : ''}
            </div>
            <div class="shot-dim">${fmtLen(c.W)} wide · ${fmtLen(c.H)} tall</div>
          </div>`).join('')}
        </div>
      </div>

      <div class="grid g-2-1" style="margin-top:16px">
        <div class="card pad-0">
          <div class="card-head" style="padding:16px 18px 0"><h2>Dimension &amp; spec table</h2><span class="sub">Differences are relative to ${esc(cars[0] ? cars[0].name : 'car 1')}</span></div>
          <div style="overflow-x:auto"><table class="data"><thead><tr><th>Metric</th>
            ${cars.map((c,i)=>`<th class="num" style="color:${COLORS[i%COLORS.length]}">${esc(disp(c))}</th>`).join('')}
            ${cars.length===2 ? `<th class="num">Difference</th>` : ''}</tr></thead><tbody>
            ${rows.map(([label, f, type]) => `<tr><td class="rowlabel">${label}</td>
              ${cars.map(c=>`<td class="num">${cell(c,f,type)}</td>`).join('')}
              ${cars.length===2 && cars[0][f]!=null && cars[1][f]!=null ? `<td class="num ${Math.abs(cars[1][f]-cars[0][f])<0.05?'zero':(type===1?(cars[1][f]>cars[0][f]?'pos':'neg'):'')}">${type===1?fmtDelta(cars[1][f]-cars[0][f]):(cars[1][f]-cars[0][f]>0?'+':'')+Math.round(cars[1][f]-cars[0][f]).toLocaleString('en-US')}</td>` : ''}
            </tr>`).join('')}
          </tbody></table></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>Standard garage precheck</h2><span class="sub">20 ft / 6.1 m deep</span></div>
          ${cars.map((c,i)=>{
            const spare=240-(c.Lx||c.L);
            return `<div class="verdict-item ${spare>=36?'v-ok':spare>=12?'v-tight':'v-no'}" style="margin-bottom:9px">
              <span class="vmark">${icon(verdictMark(spare>=36?'ok':spare>=12?'tight':'no'))}</span>
              <div class="vtext"><div class="vtitle">${esc(disp(c))}</div><div class="vdesc">${spare>=0?fmtLen(spare)+' to spare':'Over by '+fmtLen(-spare)}</div></div>
              <span class="vnum">${spare>=0?'✓':'✕'}</span></div>`;
          }).join('')}
          <div class="divider"></div>
          <button class="btn primary" data-action="goto" data-view="garage" style="width:100%">${icon('i-garage')} Full garage fit check</button>
          <div class="row" style="margin-top:10px"><button class="btn sm" data-action="export" style="flex:1">${icon('i-download')} Export CSV</button>
          <button class="btn sm" data-action="print" style="flex:1">${icon('i-print')} Print</button></div>
        </div>
      </div>`;
    },
    mount() {},
  };

  /* ---------- Garage ---------- */
  V.garage = {
    html() {
      const g = state.garage, car = getCar(g.carKey) || allCars()[0];
      const R = garageCalc(car, g);
      const gc = R.overall;
      const dimFields = [
        ['depthIn', 'Inside depth'], ['widthIn', 'Inside width'],
        ['doorWidthIn', 'Door opening width'], ['doorHeightIn', 'Door opening height'],
      ];
      const dimInput = (k, label) => {
        const v = g.dims[k];
        if (state.units === 'cm' || state.units === 'm') return `<label class="field">${label} (${state.units})<input type="number" data-gdim="${k}" value="${(v*UNITS[state.units].f).toFixed(state.units==='cm'?0:2)}" step="${state.units==='cm'?1:0.05}" min="0"></label>`;
        return `<label class="field">${label} (ft + in)<div class="input-row">
          <input type="number" data-gft="${k}" value="${Math.floor(v/12)}" min="0" max="60" style="width:60px"><span class="u">ft</span>
          <input type="number" data-gin="${k}" value="${(v%12).toFixed(1)}" min="0" max="11.9" step="0.5" style="width:70px"><span class="u">in</span></div></label>`;
      };
      return `
      <div class="page-head"><div><div class="eyebrow">Tool 02</div><h1 class="section-title">Will it fit in my garage?</h1>
        <p class="section-sub">Every dimension is editable. Adjust door swing, mirrors, roof box, walking clearance and park multiple vehicles side by side.</p></div>
        <div class="right"><button class="btn sm" data-action="garage-save">${icon('i-star')} Save garage profile</button>
          <button class="btn sm" data-action="garage-find">${icon('i-search')} Find cars that fit</button>
          <button class="btn sm" data-action="export">${icon('i-download')} Export</button></div></div>

      <div class="grid g-1-2">
        <div class="grid" style="gap:14px;align-content:start">
          <div class="card">
            <div class="card-head"><h2>Your car</h2><div class="right">${tag(car.body||car.group,'v')}</div></div>
            ${pickerHTML(car,'garage','','Choose a vehicle…')}
            <div class="mini-spec" style="margin-top:10px;font-size:11px;color:var(--muted)">
              <span>L <b class="mono">${fmtLen(car.Lx||car.L)}</b></span><span>W <b class="mono">${fmtLen(car.Wx||car.W)}</b></span>
              <span>H <b class="mono">${fmtLen(car.Hx||car.H)}</b></span></div>
            <div class="row" style="margin-top:12px"><button class="btn sm" data-action="open-car" data-key="${esc(car.key)}">${icon('i-info')} Full spec sheet</button></div>
          </div>

          <div class="card">
            <div class="card-head"><h2>Your garage</h2></div>
            <div class="pill-tabs" style="margin-bottom:14px">
              ${PRESETS.map(p=>`<button class="pill ${g.presetId===p.id?'active':''}" data-action="garage-preset" data-id="${p.id}">${esc(p.name)}</button>`).join('')}
              <button class="pill ${g.presetId==='custom'?'active':''}" data-action="garage-preset" data-id="custom">Custom</button>
            </div>
            <div class="grid g2">${dimFields.map(([k,l])=>dimInput(k,l)).join('')}</div>
            <div class="divider"></div>
            <div class="grid g2">
              <label class="field">Vehicles parked side by side<select data-gopt="nCars">${[1,2,3].map(n=>`<option value="${n}" ${g.nCars===n?'selected':''}>${n} vehicle${n>1?'s':''}</option>`).join('')}</select></label>
              <label class="field">Walk-past clearance (${state.units})<input type="number" data-gopt-in="walkIn" value="${(g.walkIn*UNITS[state.units].f).toFixed(state.units==='cm'?0:1)}" min="0"></label>
              <label class="field">Door-swing clearance (${state.units})<input type="number" data-gopt-in="swingIn" value="${(g.swingIn*UNITS[state.units].f).toFixed(state.units==='cm'?0:1)}" min="0"></label>
              <label class="field">Mirror allowance (${state.units})<input type="number" data-gopt-in="mirrorIn" value="${(g.mirrorIn*UNITS[state.units].f).toFixed(state.units==='cm'?0:1)}" min="0"></label>
            </div>
            <label class="checkline" style="margin-top:14px"><input type="checkbox" data-gcheck="roofBox" ${g.roofBox?'checked':''}> Roof box / bike rack on top</label>
            ${g.roofBox ? `<label class="field" style="margin-top:10px">Added height (${state.units})<input type="number" data-gopt-in="roofIn" value="${(g.roofIn*UNITS[state.units].f).toFixed(state.units==='cm'?0:1)}" min="0"></label>` : ''}
          </div>

          ${state.garageProfiles.length ? `<div class="card"><div class="card-head"><h2>Saved garage profiles</h2></div>
            ${state.garageProfiles.map((p,i)=>`<div class="rank-row"><span class="rk">${i+1}</span><span class="rn">${esc(p.name)}</span>
              <button class="btn sm" data-action="garage-load" data-i="${i}">Load</button>
              <button class="icon-btn" data-action="garage-delete" data-i="${i}">${icon('i-trash')}</button></div>`).join('')}</div>` : ''}
        </div>

        <div class="grid" style="gap:14px;align-content:start">
          <div class="big-verdict ${gc==='ok'?'v-ok':gc==='tight'?'v-tight':'v-no'}">
            <span class="bvicon">${icon(gc==='ok'?'i-check':gc==='tight'?'i-info':'i-close')}</span>
            <div><b>${verdictText(gc)}</b><span>${esc(car.name)} in ${esc((PRESETS.find(p=>p.id===g.presetId)||{name:'custom garage'}).name)}</span></div>
            <div style="margin-left:auto;text-align:right"><div class="mono" style="font-size:22px;font-weight:800">${R.checks.filter(c=>c.verdict!=='no').length}/${R.checks.length}</div><span>checks passed</span></div>
          </div>

          <div class="card">
            <div class="card-head"><h2>Fit checks</h2><span class="sub">Click a row to see the reasoning</span></div>
            <div class="verdict-list">${R.checks.map(c=>`<div class="verdict-item v-${c.verdict}">
              <span class="vmark">${icon(verdictMark(c.verdict))}</span>
              <div class="vtext"><div class="vtitle">${c.title}</div><div class="vdesc">${esc(c.desc)}</div></div>
              <div style="text-align:right"><div class="vnum">${c.spare>=0?fmtLen(c.spare):'−'+fmtLen(-c.spare)}</div>
              <div class="small muted">${c.spare>=0?'to spare':'over the limit'}</div></div>
            </div>`).join('')}</div>
          </div>

          <div class="grid g2">
            <div class="card"><div class="card-head"><h2>Side view</h2><span class="sub">To scale</span></div>
              ${sideViewSvg(car,g,R)}<div class="svg-caption">Garage depth ${fmtLen(g.dims.depthIn)} · vehicle ${fmtLen(R.L)} · ${fmtLen(Math.max(0,g.dims.depthIn-R.L))} remaining</div></div>
            <div class="card"><div class="card-head"><h2>Front view</h2><span class="sub">Door opening</span></div>
              ${frontViewSvg(car,g,R)}<div class="svg-caption">Opening ${fmtLen(g.dims.doorWidthIn)} × ${fmtLen(g.dims.doorHeightIn)} · mirrors ${fmtLen(R.mirrors)}</div></div>
          </div>
          <div class="note">Method: published maximum length / width / height, estimated mirrors (+${fmtLen(g.mirrorIn)}), and door-opening clearance. Verdicts are indicative — measure your own garage before buying.</div>
        </div>
      </div>`;
    },
    mount(root) {
      $$('[data-gdim]', root).forEach((el) => el.addEventListener('change', () => {
        state.garage.dims[el.dataset.gdim] = clamp(Number(el.value) / UNITS[state.units].f, 0, 2000);
        state.garage.presetId = 'custom'; refresh();
      }));
      ['data-gft', 'data-gin'].forEach((attr) => $$('[' + attr + ']', root).forEach((el) => el.addEventListener('change', () => {
        const k = el.dataset.gft || el.dataset.gin;
        const ft = Number($('[data-gft="' + k + '"]', root).value) || 0;
        const inch = Number($('[data-gin="' + k + '"]', root).value) || 0;
        state.garage.dims[k] = clamp(ft * 12 + inch, 0, 2000);
        state.garage.presetId = 'custom'; refresh();
      })));
      $$('[data-gopt]', root).forEach((el) => el.addEventListener('change', () => { state.garage[el.dataset.gopt] = Number(el.value); refresh(); }));
      $$('[data-gopt-in]', root).forEach((el) => el.addEventListener('change', () => {
        state.garage[el.dataset.goptIn] = clamp(Number(el.value) / UNITS[state.units].f, 0, 500); refresh();
      }));
      $$('[data-gcheck]', root).forEach((el) => el.addEventListener('change', () => { state.garage[el.dataset.gcheck] = el.checked; refresh(); }));
    },
  };

  /* ---------- Cost ---------- */
  V.cost = {
    html() {
      const c = state.cost, p = currentPrices(), picks = c.picks.map((x) => ({ ...x, car: getCar(x.key) })).filter((x) => x.car);
      const results = picks.map((x, i) => {
        const v = x.car.variants[x.vi] || null;
        const y = yearlyCost(v, p, c.miles);
        return { ...x, v, y, color: COLORS[i % COLORS.length] };
      });
      const cheapest = results.filter(r => r.y != null).sort((a,b)=>a.y-b.y)[0];
      const ranked = CARS.map((car) => {
        const vals = car.variants.map((v) => yearlyCost(v, p, c.miles)).filter((v) => v != null);
        return { car, cost: vals.length ? Math.min(...vals) : null };
      }).filter((x) => x.cost != null).sort((a,b)=>a.cost-b.cost).slice(0, 10);
      const years = [1,2,3,4,5];
      return `
      <div class="page-head"><div><div class="eyebrow">Tool 03</div><h1 class="section-title">What will it cost to drive?</h1>
        <p class="section-sub">Compare up to 5 powertrains side by side, any state, any mileage, your own fuel prices, with 5-year projections.</p></div>
        <div class="right"><button class="btn sm" data-action="export">${icon('i-download')} Export CSV</button>
          <button class="btn sm" data-action="print">${icon('i-print')} Print</button></div></div>

      <div class="grid g-1-2" style="align-items:start">
        <div class="grid" style="gap:14px">
          <div class="card">
            <div class="card-head"><h2>Assumptions</h2></div>
            <div class="grid g2">
              <label class="field">State / region<select data-cost="state">
                <option value="US" ${c.state==='US'?'selected':''}>US average</option>
                ${STATES.map(s=>`<option value="${s.code}" ${c.state===s.code?'selected':''}>${esc(s.name)}</option>`).join('')}
              </select></label>
              <label class="field">Miles per year<input type="number" data-cost="miles" value="${c.miles}" min="500" max="200000" step="500"></label>
            </div>
            <label class="checkline" style="margin-top:14px"><input type="checkbox" data-costcheck="custom" ${c.custom?'checked':''}> Use my own prices</label>
            ${c.custom ? `<div class="grid g2" style="margin-top:12px">
              <label class="field">Regular ($/gal)<input type="number" step="0.01" data-costprice="gas" value="${p.gas}"></label>
              <label class="field">Premium ($/gal)<input type="number" step="0.01" data-costprice="premium" value="${p.premium}"></label>
              <label class="field">Diesel ($/gal)<input type="number" step="0.01" data-costprice="diesel" value="${p.diesel}"></label>
              <label class="field">Electric (¢/kWh)<input type="number" step="0.1" data-costprice="elecCents" value="${p.elecCents}"></label>
            </div>` : `<div class="note" style="margin-top:12px">${c.state==='US'?'National average':STATES.find(s=>s.code===c.state).name}: ${money2(p.gas)}/gal regular · ${money2(p.premium)}/gal premium · ${money2(p.diesel)}/gal diesel · ${p.elecCents.toFixed(1)}¢/kWh. EIA week ${META.gasWeek} · electricity ${META.elecMonth}.</div>`}
          </div>

          <div class="card">
            <div class="card-head"><h2>Add a vehicle</h2><span class="sub">${picks.length}/5 selected</span></div>
            ${pickerHTML(null,'cost','','Search a car to add…')}
            <div class="small muted" style="margin-top:9px">Vehicles with multiple powertrains let you switch the variant below.</div>
          </div>

          <div class="card">
            <div class="card-head"><h2>Fuel prices by state</h2><span class="sub">Regular gasoline</span></div>
            ${hbars([...STATES].sort((a,b)=>a.gas-b.gas).slice(0,5).concat([...STATES].sort((a,b)=>b.gas-a.gas).slice(0,3)).map(s=>({label:s.name,value:s.gas})), v=>money2(v))}
            <div class="svg-caption">Cheapest five and most expensive three states, from the bundled EIA dataset.</div>
          </div>
        </div>

        <div class="grid" style="gap:14px;align-content:start">
          <div class="cost-hero">
            <div class="eyebrow">Cheapest of your selection</div>
            ${cheapest ? `<div class="amt">${money(cheapest.y)}<span style="font-size:14px;font-weight:600;color:var(--muted)"> / year</span></div>
              <div class="sub">${esc(cheapest.car.name)} · ${TYPE_LABEL[cheapest.v.type] || cheapest.v.type} · ${esc(c.state==='US'?'US average':STATES.find(s=>s.code===c.state).name)} · ${int(c.miles)} mi/yr</div>
              <div class="chips"><span class="chip">Per month<b>${money(cheapest.y/12)}</b></span>
                <span class="chip">Per 100 miles<b>${money2(cheapest.y/c.miles*100)}</b></span>
                <span class="chip">5 years<b>${money(cheapest.y*5)}</b></span>
                <span class="chip">Efficiency<b>${cheapest.v.mpg?cheapest.v.mpg+' mpg':(cheapest.v.kwh100||0).toFixed(1)+' kWh/100mi'}</b></span></div>`
              : `<div class="amt">—</div><div class="sub">Add a vehicle with efficiency data to see results.</div>`}
          </div>

          <div class="card">
            <div class="card-head"><h2>Your selection</h2><div class="right"><button class="btn sm" data-action="cost-clear">Clear all</button></div></div>
            ${results.length ? results.map((r,i)=>`<div class="verdict-item" style="margin-bottom:9px;border-color:${r.color}44">
              <span class="vmark" style="background:${r.color}30;color:${r.color}">${icon('i-car')}</span>
              <div class="vtext"><div class="vtitle">${esc(r.car.name)} <span class="muted small">· ${esc(r.car.years)}</span></div>
                <div class="row" style="margin-top:7px">${r.car.variants.map((v,j)=>`<button class="variant-chip ${j===r.vi?'active':''}" data-action="cost-variant" data-i="${i}" data-vi="${j}">${TYPE_LABEL[v.type]||v.type}</button>`).join('')}</div>
                <div class="vdesc">${!r.v?'No EPA efficiency data for this generation':(r.v.mpg?r.v.mpg+' mpg combined':(r.v.kwh100||0).toFixed(1)+' kWh/100 mi')}${r.v&&r.v.rangeMi?' · '+r.v.rangeMi+' mi EV range':''}${r.v&&r.v.premium?' · premium fuel':''}</div></div>
              <div style="text-align:right"><div class="vnum" style="color:${r.color}">${r.y==null?'—':money(r.y)}</div><div class="small muted">per year</div>
                <button class="icon-btn" style="margin-top:7px" data-action="cost-remove" data-i="${i}">${icon('i-trash')}</button></div>
            </div>`).join('') : `<div class="empty-state">${icon('i-cost')}<b>No vehicles selected</b>Use the search box to add one.</div>`}
          </div>

          <div class="card">
            <div class="card-head"><h2>Yearly cost comparison</h2><span class="sub">${state.units==='cm'||state.units==='m'?'km':'miles'}: ${int(c.miles)}/yr</span></div>
            ${results.filter(r=>r.y!=null).length ? hbars(results.filter(r=>r.y!=null).map(r=>({label:r.car.name+' · '+(TYPE_LABEL[r.v.type]||r.v.type),value:r.y,color:r.color})), v=>money(v)) : '<div class="note">Add vehicles to see the comparison chart.</div>'}
            <div class="divider"></div>
            <h3 style="font-size:12.5px;margin:0 0 10px">5-year cumulative projection</h3>
            <div class="chart-wrap">${lineChart(results.filter(r=>r.y!=null).map(r=>({values:years.map(y=>r.y*y),color:r.color})), years.map(y=>'Year '+y), v=>'$'+Math.round(v/1000)+'k')}</div>
            <div class="legend">${results.filter(r=>r.y!=null).map(r=>`<span><i style="background:${r.color}"></i>${esc(r.car.name)} · ${TYPE_LABEL[r.v.type]||r.v.type}</span>`).join('')}</div>
          </div>

          <div class="card">
            <div class="card-head"><h2>Cheapest cars to drive right now</h2><span class="sub">Using your current assumptions</span></div>
            ${ranked.map((r,i)=>`<div class="rank-row"><span class="rk">${i+1}</span>
              <span class="rn" data-action="cost-check" data-key="${esc(r.car.key)}" style="cursor:pointer">${esc(r.car.name)}</span>
              <span class="rv">${money(r.cost)}/yr</span>
              <button class="icon-btn" data-action="add-to-compare" data-key="${esc(r.car.key)}" title="Compare">${icon('i-plus')}</button></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="note" style="margin-top:16px">Assumes EPA combined efficiency and home charging at residential rates. Real-world costs vary with driving style, weather, trim and public charging. PHEVs use the EPA utility factor to blend electric and gas miles.</div>`;
    },
    mount(root) {
      $$('[data-cost]', root).forEach((el) => el.addEventListener('change', () => {
        state.cost[el.dataset.cost] = el.dataset.cost === 'miles' ? clamp(Number(el.value), 500, 200000) : el.value;
        refresh();
      }));
      $$('[data-costcheck]', root).forEach((el) => el.addEventListener('change', () => { state.cost[el.dataset.costcheck] = el.checked; refresh(); }));
      $$('[data-costprice]', root).forEach((el) => el.addEventListener('change', () => {
        state.cost.prices[el.dataset.costprice] = Math.max(0, Number(el.value)); refresh();
      }));
    },
  };

  /* ---------- Towing ---------- */
  V.towing = {
    html() {
      const t = state.towing;
      let models = TOW_MODELS.slice();
      if (t.q) models = models.filter((c) => searchText(c).includes(t.q.toLowerCase()));
      if (t.min) models = models.filter((c) => Math.max(...c.towingTrims.map(x=>x.lbs)) >= t.min);
      models = models.sort((a,b)=>{
        const ma=Math.max(...a.towingTrims.map(x=>x.lbs)), mb=Math.max(...b.towingTrims.map(x=>x.lbs));
        return t.sort==='max'?mb-ma:t.sort==='name'?a.name.localeCompare(b.name):ma-mb;
      });
      // A workspace saved before the dedupe fix may point at a non-canonical
      // variant key; resolve it back to the model via its slug.
      const openKey = t.open && (getCar(t.open) || {}).slug;
      const open = TOW_MODELS.find(c=>c.key===t.open || (openKey && c.slug===openKey)) || null;
      const allTrims = TOW_TRIMS;
      const over = t.min ? allTrims.filter(x=>x.lbs>=t.min).length : allTrims.length;
      return `
      <div class="page-head"><div><div class="eyebrow">Tool 04</div><h1 class="section-title">Towing capacity explorer</h1>
        <p class="section-sub">${int(META.counts.towingTrims)} trim-level ratings across ${META.counts.towingModels} models. Search, filter by the load you need, and inspect every configuration.</p></div>
        <div class="right"><button class="btn sm" data-action="export">${icon('i-download')} Export CSV</button></div></div>

      <div class="grid g4" style="margin-bottom:16px">
        <div class="stat"><div class="k">Models</div><div class="v">${int(models.length)}</div><div class="d">matching your filters</div></div>
        <div class="stat"><div class="k">Max rating</div><div class="v">${int(Math.max(0,...allTrims.map(x=>x.lbs)))}</div><div class="d">lb, highest trim in database</div></div>
        <div class="stat"><div class="k">${t.min ? 'Trims ≥ ' + int(t.min) + ' lb' : 'Rated trims'}</div><div class="v">${int(over)}</div><div class="d">of ${int(allTrims.length)} configurations</div></div>
        <div class="stat"><div class="k">Your filter</div><div class="v">${t.min?int(t.min):'Any'}</div><div class="d">minimum towing capacity</div></div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="filters">
          <label class="field wide">Search model<input type="text" data-tow="q" value="${esc(t.q)}" placeholder="e.g. F-150, Ranger, Telluride…"></label>
          <label class="field">Minimum capacity (lb)<input type="number" data-tow="min" value="${t.min}" min="0" step="500"></label>
          <label class="field">Sort by<select data-tow="sort">
            <option value="max" ${t.sort==='max'?'selected':''}>Highest capacity</option>
            <option value="min" ${t.sort==='min'?'selected':''}>Lowest capacity</option>
            <option value="name" ${t.sort==='name'?'selected':''}>Name A–Z</option></select></label>
        </div>
        <div class="row" style="margin-top:12px">${[0,2000,3500,5000,7000,10000,14000].map(v=>`<button class="pill ${t.min===v?'active':''}" data-action="tow-min" data-v="${v}">${v?int(v)+' lb+':'All'}</button>`).join('')}</div>
      </div>

      <div class="grid g2">
        <div class="card pad-0">
          <div class="card-head" style="padding:16px 18px 0"><h2>Models (${models.length})</h2><span class="sub">Click to inspect trims</span></div>
          <div style="max-height:620px;overflow-y:auto">
          ${models.length ? models.map((c)=>{
            const mx=Math.max(...c.towingTrims.map(x=>x.lbs)), mn=Math.min(...c.towingTrims.map(x=>x.lbs));
            return `<div class="rank-row" style="padding:10px 18px;cursor:pointer;${t.open===c.key?'background:var(--surface-2)':''}" data-action="tow-open" data-key="${esc(c.key)}">
              <span class="rk">${icon('i-tow')}</span><span class="rn"><b>${esc(towLabel(c))}</b><br><span class="muted small">${c.towingTrims.length} trims · ${mn===mx?int(mx)+' lb':int(mn)+'–'+int(mx)+' lb'} · ${esc(c.towingYear||'')}</span></span>
              <span class="rv">${int(mx)} lb</span><button class="icon-btn" data-action="open-car" data-key="${esc(c.key)}">${icon('i-chevron')}</button></div>`;
          }).join('') : `<div class="empty-state">${icon('i-search')}<b>No models match</b>Lower the minimum capacity or change your search.</div>`}
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>${open ? esc(towLabel(open)) + ' · trim ratings' : 'Trim breakdown'}</h2><span class="sub">${open?open.towingTrims.length+' configurations':'Select a model'}</span></div>
          ${open ? `<div style="max-height:560px;overflow-y:auto">${hbars(open.towingTrims.slice().sort((a,b)=>b.lbs-a.lbs).map(x=>({label:x.trim.length>42?x.trim.slice(0,42)+'…':x.trim,value:x.lbs})), v=>int(v)+' lb')}</div>
            <div class="divider"></div>
            <div class="row"><button class="btn sm primary" data-action="add-to-compare" data-key="${esc(open.key)}">${icon('i-plus')} Compare this car</button>
              <button class="btn sm" data-action="garage-check" data-key="${esc(open.key)}">${icon('i-garage')} Garage fit</button></div>`
            : `<div class="empty-state">${icon('i-tow')}<b>Pick a model on the left</b>Every trim's rated capacity will appear here as a bar chart.</div>`}
        </div>
      </div>
      <div class="note" style="margin-top:16px">Tow ratings are manufacturer figures for specific configurations and model years. Always confirm with your owner's manual, payload, tongue weight and local regulations before towing.</div>`;
    },
    mount(root) {
      $$('[data-tow]', root).forEach((el) => {
        const ev = el.type === 'text' || el.type === 'number' ? 'input' : 'change';
        el.addEventListener(ev, () => {
          const k = el.dataset.tow;
          state.towing[k] = k === 'min' ? Math.max(0, Number(el.value) || 0) : el.value;
          const pos = el.selectionStart;
          render();
          const again = $('[data-tow="' + k + '"]');
          if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (_) {} }
        });
      });
    },
  };

  /* ---------- Library ---------- */
  V.library = {
    html() {
      const f = state.library;
      let list = allCars();
      if (f.q) list = list.filter((c) => searchText(c).includes(f.q.toLowerCase()));
      if (f.make) list = list.filter((c) => c.make === f.make);
      if (f.group) list = list.filter((c) => c.group === f.group);
      if (f.currentOnly) list = list.filter((c) => c.current);
      if (f.favOnly) list = list.filter((c) => state.favorites.includes(c.key));
      list = list.filter((c) => (c.Lx||c.L||0) <= f.maxLen && (c.msrp||0) <= f.maxPrice);
      const sorters = {
        name: (a,b)=>a.name.localeCompare(b.name),
        length: (a,b)=>(b.Lx||b.L||0)-(a.Lx||a.L||0),
        width: (a,b)=>(b.Wx||b.W||0)-(a.Wx||a.W||0),
        height: (a,b)=>(b.Hx||b.H||0)-(a.Hx||a.H||0),
        price: (a,b)=>(a.msrp||1e9)-(b.msrp||1e9),
        hp: (a,b)=>(b.hp||0)-(a.hp||0),
        tow: (a,b)=>(b.tow||0)-(a.tow||0),
      };
      list = list.slice().sort(sorters[f.sort] || sorters.name);
      const shown = list.slice(0, f.limit);
      const makes = [...new Set(CARS.map(c=>c.make))].sort();
      const groups = [...new Set(CARS.map(c=>c.group))].sort();
      return `
      <div class="page-head"><div><div class="eyebrow">Database</div><h1 class="section-title">Car library</h1>
        <p class="section-sub">${int(list.length)} of ${int(allCars().length)} vehicles match. Filter, sort, star, export, or add your own car with custom dimensions.</p></div>
        <div class="right">
          <button class="btn sm" data-action="export">${icon('i-download')} Export CSV</button>
          <button class="btn primary sm" data-action="custom-new">${icon('i-plus')} Add custom vehicle</button>
        </div></div>

      <div class="card" style="margin-bottom:16px">
        <div class="filters">
          <label class="field wide">Search<input type="text" data-lib="q" value="${esc(f.q)}" placeholder="Make, model, body style, year…"></label>
          <label class="field">Make<select data-lib="make"><option value="">All makes</option>${makes.map(m=>`<option value="${esc(m)}" ${f.make===m?'selected':''}>${esc(m)}</option>`).join('')}</select></label>
          <label class="field">Category<select data-lib="group"><option value="">All categories</option>${groups.map(m=>`<option value="${esc(m)}" ${f.group===m?'selected':''}>${esc(m)}</option>`).join('')}</select></label>
          <label class="field">Sort by<select data-lib="sort">${Object.keys(sorters).map(k=>`<option value="${k}" ${f.sort===k?'selected':''}>${{name:'Name A–Z',length:'Longest first',width:'Widest first',height:'Tallest first',price:'Cheapest first',hp:'Most power',tow:'Most towing'}[k]}</option>`).join('')}</select></label>
        </div>
        <div class="grid g4" style="margin-top:14px">
          <label class="field">Max length: <b class="mono" style="color:var(--ink)">${fmtLen(f.maxLen)}</b><input type="range" data-librange="maxLen" min="120" max="300" step="1" value="${f.maxLen}"></label>
          <label class="field">Max price: <b class="mono" style="color:var(--ink)">${money(f.maxPrice)}</b><input type="range" data-librange="maxPrice" min="10000" max="200000" step="5000" value="${f.maxPrice}"></label>
          <label class="checkline"><input type="checkbox" data-libcheck="currentOnly" ${f.currentOnly?'checked':''}> Current generations only</label>
          <label class="checkline"><input type="checkbox" data-libcheck="favOnly" ${f.favOnly?'checked':''}> Favorites only (${state.favorites.length})</label>
        </div>
        <div class="row" style="margin-top:12px"><button class="btn sm" data-action="lib-reset">Reset filters</button>
          <span class="spacer"></span><span class="small muted">Showing ${shown.length} of ${list.length}</span></div>
      </div>

      ${shown.length ? `<div class="car-grid">${shown.map(c=>`
        <div class="car-tile" data-action="open-car" data-key="${esc(c.key)}">
          <button class="ct-star ${state.favorites.includes(c.key)?'on':''}" data-action="fav" data-key="${esc(c.key)}" title="Favorite">${icon('i-star')}</button>
          <div class="thumb">${carThumb(c)}</div>
          <div class="ct-name">${esc(disp(c))} ${c.custom?tag('custom','v'):''}</div>
          <div class="ct-meta">${esc(c.years)} · ${esc(c.body||c.group)} · ${c.seats||'—'} seats</div>
          <div class="ct-dims"><span>L ${fmtLen(c.Lx||c.L)}</span><span>W ${fmtLen(c.Wx||c.W)}</span><span>H ${fmtLen(c.Hx||c.H)}</span></div>
        </div>`).join('')}</div>
        ${list.length > shown.length ? `<div style="text-align:center;margin-top:18px"><button class="btn primary" data-action="lib-more">Load ${Math.min(60,list.length-shown.length)} more</button></div>` : ''}`
        : `<div class="card"><div class="empty-state">${icon('i-search')}<b>No vehicles match these filters</b>Try resetting them or add a custom vehicle.</div></div>`}`;
    },
    mount(root) {
      $$('[data-lib]', root).forEach((el) => el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => {
        state.library[el.dataset.lib] = el.value; state.library.limit = 60;
        const pos = el.selectionStart;
        refresh();
        const again = $('[data-lib="' + el.dataset.lib + '"]');
        if (again && el.tagName === 'INPUT') { again.focus(); try { again.setSelectionRange(pos,pos); } catch (_) {} }
      }));
      $$('[data-librange]', root).forEach((el) => el.addEventListener('input', () => {
        state.library[el.dataset.librange] = Number(el.value);
        const lbl = el.parentElement.querySelector('b');
        if (lbl) lbl.textContent = el.dataset.librange === 'maxLen' ? fmtLen(Number(el.value)) : money(Number(el.value));
      }));
      $$('[data-librange]', root).forEach((el) => el.addEventListener('change', () => refresh()));
      $$('[data-libcheck]', root).forEach((el) => el.addEventListener('change', () => { state.library[el.dataset.libcheck] = el.checked; refresh(); }));
    },
  };

  /* ---------- Insights ---------- */
  V.insights = {
    html() {
      const withL = CARS.filter(c=>c.Lx);
      const byGroup = {};
      CARS.forEach(c=>{ (byGroup[c.group] = byGroup[c.group] || []).push(c); });
      const groupStats = Object.entries(byGroup).map(([k,arr])=>({label:k,value:avg(arr.filter(c=>c.Lx).map(c=>c.Lx)),n:arr.length})).sort((a,b)=>b.value-a.value);
      const top = (field, n=8, dir=1) => CARS.filter(c=>c[field]!=null).slice().sort((a,b)=>dir*(b[field]-a[field])).slice(0,n);
      const makesCount = {}; CARS.forEach(c=>makesCount[c.make]=(makesCount[c.make]||0)+1);
      const topMakes = Object.entries(makesCount).sort((a,b)=>b[1]-a[1]).slice(0,12);
      const types = {}; CARS.forEach(c=>c.variants.forEach(v=>types[v.type]=(types[v.type]||0)+1));
      const typeColors = {gas:'#8b7bff',hybrid:'#4d8dff',ev:'#35d6a4',phev:'#f7b955',diesel:'#ff6b9d'};
      const segs = Object.entries(types).map(([k,v])=>({label:TYPE_LABEL[k]||k,value:v,color:typeColors[k]||'#888'}));
      const evs = CARS.filter(c=>c.variants.some(v=>v.type==='ev'));
      const bins = [0,0,0,0,0,0];
      CARS.forEach(c=>{ if(c.Lx) bins[clamp(Math.floor((c.Lx-140)/30),0,5)]++; });
      const binLabels = ['<170″','170–200″','200–230″','230–260″','260–290″','290″+'];
      const p = currentPrices();
      const stateSavings = STATES.map(s=>{
        const price={gas:s.gas,premium:s.premium,diesel:s.diesel,elecCents:s.elecCents};
        const gasCar=CARS.find(c=>c.variants.some(v=>v.type==='gas'))?.variants.find(v=>v.type==='gas');
        const evCar=evs[0]?.variants.find(v=>v.type==='ev');
        const g=gasCar?yearlyCost(gasCar,price,13500):0, e=evCar?yearlyCost(evCar,price,13500):0;
        return {label:s.name,value:Math.round(g-e),gas:g,ev:e};
      }).sort((a,b)=>b.value-a.value);
      return `
      <div class="page-head"><div><div class="eyebrow">Analytics</div><h1 class="section-title">Insights &amp; rankings</h1>
        <p class="section-sub">Every chart is computed locally from the ${int(CARS.length)}-vehicle database. Nothing is sent anywhere.</p></div>
        <div class="right"><button class="btn sm" data-action="export">${icon('i-download')} Export CSV</button><button class="btn sm" data-action="print">${icon('i-print')} Print report</button></div></div>

      <div class="grid g4" style="margin-bottom:16px">
        <div class="stat"><div class="k">Average length</div><div class="v">${fmtLen(avg(withL.map(c=>c.Lx)))}</div><div class="d">across all generations</div></div>
        <div class="stat"><div class="k">Average width</div><div class="v">${fmtLen(avg(CARS.filter(c=>c.Wx).map(c=>c.Wx)))}</div><div class="d">excluding mirrors</div></div>
        <div class="stat"><div class="k">Average height</div><div class="v">${fmtLen(avg(CARS.filter(c=>c.Hx).map(c=>c.Hx)))}</div><div class="d">tallest trim counted</div></div>
        <div class="stat"><div class="k">Electric models</div><div class="v">${evs.length}</div><div class="d">${int(segs.find(s=>s.label==='Electric')?.value||0)} EV variants</div></div>
      </div>

      <div class="grid g2" style="margin-bottom:16px">
        <div class="card"><div class="card-head"><h2>Average length by category</h2><span class="sub">${state.units}</span></div>
          ${hbars(groupStats.map(g=>({label:g.label,value:g.value})), fmtLen)}
          <div class="svg-caption">${groupStats.map(g=>g.label+': '+g.n+' cars').join(' · ')}</div></div>
        <div class="card"><div class="card-head"><h2>Powertrain mix</h2><span class="sub">${int(sum(segs.map(s=>s.value)))} variants</span></div>
          <div class="row" style="gap:18px">${donut(segs)}
            <div style="flex:1">${segs.map(s=>`<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)">
              <span class="small"><i style="display:inline-block;width:9px;height:9px;border-radius:3px;background:${s.color};margin-right:7px"></i>${esc(s.label)}</span>
              <b class="mono small">${int(s.value)}</b></div>`).join('')}</div></div></div>
      </div>

      <div class="grid g2" style="margin-bottom:16px">
        <div class="card"><div class="card-head"><h2>Vehicle length distribution</h2><span class="sub">30″ buckets</span></div>
          <div class="chart-wrap"><svg viewBox="0 0 680 240">
            ${(() => { const max=Math.max(...bins); let o='';
              for(let i=0;i<=4;i++){const y=20+i*44;o+=`<line x1="46" y1="${y}" x2="664" y2="${y}" style="stroke:var(--line)"/><text x="40" y="${y+4}" text-anchor="end" style="fill:var(--muted);font:10px var(--mono)">${Math.round(max*(1-i/4))}</text>`;}
              bins.forEach((v,i)=>{const h=v/max*176, x=56+i*101, y=196-h;
                o+=`<rect x="${x}" y="${y}" width="72" height="${h}" rx="5" style="fill:url(#gbar)"/><text x="${x+36}" y="${y-6}" text-anchor="middle" style="fill:var(--ink-2);font:11px var(--mono)">${v}</text>
                <text x="${x+36}" y="216" text-anchor="middle" style="fill:var(--muted);font:10px var(--font)">${binLabels[i]}</text>`;});
              return o; })()}
            <defs><linearGradient id="gbar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5652e6" stop-opacity=".35"/></linearGradient></defs>
          </svg></div></div>
        <div class="card"><div class="card-head"><h2>Makes with the most models</h2></div>
          ${hbars(topMakes.map(([k,v])=>({label:k,value:v})), v=>v+' models')}</div>
      </div>

      <div class="grid g3">
        ${[['Longest','Lx',fmtLen],['Widest','Wx',fmtLen],['Tallest','Hx',fmtLen]].map(([title,field,fmt])=>`
          <div class="card"><div class="card-head"><h2>${title}</h2></div>
          ${top(field,8).map((c,i)=>`<div class="rank-row"><span class="rk">${i+1}</span>
            <span class="rn" style="cursor:pointer" data-action="open-car" data-key="${esc(c.key)}">${esc(disp(c))}</span>
            <span class="rv">${fmt(c[field])}</span></div>`).join('')}</div>`).join('')}
      </div>
      <div class="grid g3" style="margin-top:16px">
        <div class="card"><div class="card-head"><h2>Cheapest MSRP</h2></div>
          ${top('msrp',8,-1).map((c,i)=>`<div class="rank-row"><span class="rk">${i+1}</span><span class="rn" data-action="open-car" data-key="${esc(c.key)}" style="cursor:pointer">${esc(disp(c))}</span><span class="rv">${money(c.msrp)}</span></div>`).join('')}</div>
        <div class="card"><div class="card-head"><h2>Most horsepower</h2></div>
          ${top('hp',8).map((c,i)=>`<div class="rank-row"><span class="rk">${i+1}</span><span class="rn" data-action="open-car" data-key="${esc(c.key)}" style="cursor:pointer">${esc(disp(c))}</span><span class="rv">${int(c.hp)} hp</span></div>`).join('')}</div>
        <div class="card"><div class="card-head"><h2>Longest EV range</h2></div>
          ${CARS.map(c=>({c,r:Math.max(0,...c.variants.filter(v=>v.rangeMi).map(v=>v.rangeMi))})).filter(x=>x.r).sort((a,b)=>b.r-a.r).slice(0,8).map((x,i)=>`<div class="rank-row"><span class="rk">${i+1}</span><span class="rn" data-action="open-car" data-key="${esc(x.c.key)}" style="cursor:pointer">${esc(disp(x.c))}</span><span class="rv">${int(x.r)} mi</span></div>`).join('')}</div>
      </div>

      <div class="card" style="margin-top:16px"><div class="card-head"><h2>Where an EV saves the most vs. gasoline</h2>
        <span class="sub">13,500 mi/yr, representative gas car vs. representative EV, each state's own prices</span></div>
        <div class="grid g2">
          <div>${hbars(stateSavings.slice(0,8).map(s=>({label:s.label,value:Math.max(0,s.value)})), v=>'$'+int(v)+'/yr')}</div>
          <div>${hbars(stateSavings.slice(-8).reverse().map(s=>({label:s.label,value:Math.max(0,s.value),color:'#4d8dff'})), v=>'$'+int(v)+'/yr')}</div>
        </div>
        <div class="svg-caption">Left: biggest savings. Right: smallest savings. Based on bundled EIA state prices.</div>
      </div>`;
    },
    mount() {},
  };

  /* ---------- Saved ---------- */
  V.saved = {
    html() {
      const favs = state.favorites.map(getCar).filter(Boolean);
      return `
      <div class="page-head"><div><div class="eyebrow">Your workspace</div><h1 class="section-title">Saved workspace</h1>
        <p class="section-sub">Everything you save stays on this computer. Export the whole workspace as JSON at any time.</p></div>
        <div class="right"><button class="btn sm" data-action="export-workspace">${icon('i-download')} Export workspace</button>
          <button class="btn sm" data-action="import-workspace">${icon('i-plus')} Import JSON</button></div></div>

      <div class="grid g2">
        <div class="card"><div class="card-head"><h2>Favorite vehicles (${favs.length})</h2></div>
          ${favs.length ? favs.map(c=>`<div class="rank-row"><span class="rk">${icon('i-star')}</span>
            <span class="rn" data-action="open-car" data-key="${esc(c.key)}" style="cursor:pointer">${esc(disp(c))} <span class="muted small">· ${esc(c.years)}</span></span>
            <span class="rv">${fmtLen(c.Lx||c.L)}</span>
            <button class="icon-btn" data-action="fav" data-key="${esc(c.key)}">${icon('i-trash')}</button></div>`).join('')
            : `<div class="empty-state">${icon('i-star')}<b>No favorites yet</b>Star a car in the library or from its spec sheet.</div>`}</div>

        <div class="card"><div class="card-head"><h2>Saved comparisons (${state.savedComparisons.length})</h2></div>
          ${state.savedComparisons.length ? state.savedComparisons.map((s,i)=>`<div class="rank-row"><span class="rk">${i+1}</span>
            <span class="rn"><b>${esc(s.name)}</b><br><span class="muted small">${s.keys.map(k=>getCar(k)?.name||'?').join(' vs ')}</span></span>
            <button class="btn sm" data-action="cmp-load" data-i="${i}">Load</button>
            <button class="icon-btn" data-action="cmp-delete" data-i="${i}">${icon('i-trash')}</button></div>`).join('')
            : `<div class="empty-state">${icon('i-compare')}<b>No saved comparisons</b>Use "Save comparison" in the Compare tool.</div>`}</div>

        <div class="card"><div class="card-head"><h2>Garage profiles (${state.garageProfiles.length})</h2></div>
          ${state.garageProfiles.length ? state.garageProfiles.map((p,i)=>`<div class="rank-row"><span class="rk">${icon('i-garage')}</span>
            <span class="rn"><b>${esc(p.name)}</b><br><span class="muted small">${fmtLen(p.dims.depthIn)} × ${fmtLen(p.dims.widthIn)} · door ${fmtLen(p.dims.doorWidthIn)} × ${fmtLen(p.dims.doorHeightIn)}</span></span>
            <button class="btn sm" data-action="garage-load" data-i="${i}">Load</button>
            <button class="icon-btn" data-action="garage-delete" data-i="${i}">${icon('i-trash')}</button></div>`).join('')
            : `<div class="empty-state">${icon('i-garage')}<b>No garage profiles</b>Save your garage dimensions from the Garage fit tool.</div>`}</div>

        <div class="card"><div class="card-head"><h2>Custom vehicles (${state.customCars.length})</h2>
          <div class="right"><button class="btn primary sm" data-action="custom-new">${icon('i-plus')} Add</button></div></div>
          ${state.customCars.length ? state.customCars.map(c=>`<div class="rank-row"><span class="rk">${icon('i-car')}</span>
            <span class="rn" data-action="open-car" data-key="${esc(c.key)}" style="cursor:pointer"><b>${esc(disp(c))}</b><br><span class="muted small">${fmtLen(c.L)} × ${fmtLen(c.W)} × ${fmtLen(c.H)}</span></span>
            <button class="btn sm" data-action="edit-custom" data-key="${esc(c.key)}">Edit</button>
            <button class="icon-btn" data-action="delete-custom" data-key="${esc(c.key)}">${icon('i-trash')}</button></div>`).join('')
            : `<div class="empty-state">${icon('i-plus')}<b>No custom vehicles</b>Add a car that's missing from the database with your own measurements.</div>`}</div>
      </div>`;
    },
    mount() {},
  };

  /* ---------- Settings ---------- */
  V.settings = {
    html() {
      const s = state.settings;
      return `
      <div class="page-head"><div><div class="eyebrow">Preferences</div><h1 class="section-title">Settings &amp; data</h1>
        <p class="section-sub">Control how numbers are displayed, what the tools assume by default, and manage your local workspace.</p></div></div>

      <div class="grid g2">
        <div class="card"><div class="card-head"><h2>Display</h2></div>
          <label class="field" style="margin-bottom:14px">Measurement units
            <select data-set="units">${Object.keys(UNITS).map(u=>`<option value="${u}" ${state.units===u?'selected':''}>${{in:'Inches (″)',cm:'Centimetres (cm)',ft:'Feet (ft)',m:'Metres (m)'}[u]}</option>`).join('')}</select></label>
          <label class="field" style="margin-bottom:14px">Theme
            <select data-set="theme"><option value="dark" ${state.theme==='dark'?'selected':''}>Dark (violet)</option><option value="light" ${state.theme==='light'?'selected':''}>Light</option></select></label>
          <div class="note">The violet gradient visual language is inspired by ai-1.art; the layout, tools and data model are a complete redesign for desktop. Carfitin 3.0 adds straight-on rear photography, the refreshed December 2026 dataset and GitHub integration.</div>
        </div>

        <div class="card"><div class="card-head"><h2>Defaults</h2></div>
          <label class="field" style="margin-bottom:14px">Default state for cost calculations
            <select data-set="defaultState"><option value="US">US average</option>${STATES.map(x=>`<option value="${x.code}" ${s.defaultState===x.code?'selected':''}>${esc(x.name)}</option>`).join('')}</select></label>
          <div class="grid g2">
            <label class="field">Annual mileage<input type="number" data-setnum="miles" value="${state.cost.miles}" step="500" min="500"></label>
            <label class="field">Mirror allowance (${state.units})<input type="number" data-setin="mirrorIn" value="${(state.garage.mirrorIn*UNITS[state.units].f).toFixed(1)}"></label>
            <label class="field">Roof box height (${state.units})<input type="number" data-setin="roofIn" value="${(state.garage.roofIn*UNITS[state.units].f).toFixed(1)}"></label>
            <label class="field">Walk-past clearance (${state.units})<input type="number" data-setin="walkIn" value="${(state.garage.walkIn*UNITS[state.units].f).toFixed(1)}"></label>
          </div>
          <div class="row" style="margin-top:14px"><button class="btn sm" data-action="apply-defaults">Apply state default to Cost tool</button></div>
        </div>

        <div class="card"><div class="card-head"><h2>Data provenance</h2></div>
          <table class="data"><tbody>
            <tr><td class="rowlabel">Vehicles</td><td class="num">${int(META.counts.cars)} cars · ${int(META.counts.makes)} makes</td></tr>
            <tr><td class="rowlabel">Powertrain variants</td><td class="num">${int(META.counts.powertrains)}</td></tr>
            <tr><td class="rowlabel">Tow ratings</td><td class="num">${int(META.counts.towingTrims)} trims · ${int(META.counts.towingModels)} models</td></tr>
            <tr><td class="rowlabel">Fuel markets</td><td class="num">${int(META.counts.states)} states + US average</td></tr>
            <tr><td class="rowlabel">Gas price week</td><td class="num">${META.gasWeek}</td></tr>
            <tr><td class="rowlabel">Electricity month</td><td class="num">${META.elecMonth}</td></tr>
            <tr><td class="rowlabel">Fetched</td><td class="num">${META.fetched}</td></tr>
            <tr><td class="rowlabel">Local images</td><td class="num">${int(META.counts.images)} offline WebP files (side, front, rear)</td></tr>
          </tbody></table>
          <div class="row" style="margin-top:14px">
            <button class="btn sm" data-action="open-source" data-url="https://carruler.com/">Open carruler.com ${icon('i-arrow')}</button>
            <button class="btn sm" data-action="gh-star">${icon('i-github')} Star on GitHub</button>
          </div>
          <div class="note" style="margin-top:12px">Original datasets retrieved from carruler.com (vehicle dimensions, EPA efficiency, manufacturer tow ratings, EIA state fuel prices). This desktop build adds offline storage, custom vehicles, unlimited multi-car comparison, adjustable garage physics, projections and analytics.</div>
        </div>

        <div class="card"><div class="card-head"><h2>Keyboard shortcuts</h2></div>
          <table class="data"><tbody>
            <tr><td>Command palette / global search</td><td class="num">Ctrl + K</td></tr>
            <tr><td>Export current view</td><td class="num">Ctrl + E</td></tr>
            <tr><td>Print / save as PDF</td><td class="num">Ctrl + P</td></tr>
            <tr><td>Toggle units</td><td class="num">Ctrl + U</td></tr>
            <tr><td>Toggle theme</td><td class="num">Ctrl + Shift + L</td></tr>
            <tr><td>Jump to tools</td><td class="num">Ctrl + Alt + 1…9</td></tr>
          </tbody></table>
          <div class="divider"></div>
          <div class="card-head"><h2>Workspace maintenance</h2></div>
          <div class="row"><button class="btn sm" data-action="export-workspace">${icon('i-download')} Export JSON</button>
            <button class="btn sm" data-action="import-workspace">${icon('i-plus')} Import JSON</button>
            <button class="btn sm danger" data-action="reset-workspace">${icon('i-trash')} Reset everything</button></div>
        </div>
      </div>

      <div class="card" style="margin-top:16px;text-align:center;background:var(--grad-soft);border-color:rgba(112,96,245,.3)">
        <div style="font-size:11px;letter-spacing:.16em;color:var(--muted);text-transform:uppercase">Carfitin · v${META.version}</div>
        <div style="font-size:18px;font-weight:800;margin-top:8px">Design and developed by Mr.Busy</div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:6px">Offline · unlimited · no account · no tracking</div>
        <div class="row" style="justify-content:center;margin-top:14px">
          <button class="btn sm" data-action="gh-star">${icon('i-github')} Star the repo</button>
          <button class="btn sm" data-action="gh-share">${icon('i-share')} Share Carfitin</button>
          <button class="btn sm" data-action="open-source" data-url="https://github.com/mrbusy1">${icon('i-arrow')} github.com/mrbusy1</button>
        </div>
      </div>`;
    },
    mount(root) {
      $$('[data-set]', root).forEach((el) => el.addEventListener('change', () => {
        const k = el.dataset.set;
        if (k === 'units') { state.units = el.value; save(); render(); }
        else if (k === 'theme') { setTheme(el.value); }
        else state.settings[k] = el.value;
        save();
      }));
      $$('[data-setnum]', root).forEach((el) => el.addEventListener('change', () => { state.cost.miles = clamp(Number(el.value),500,200000); refresh(); }));
      $$('[data-setin]', root).forEach((el) => el.addEventListener('change', () => {
        state.garage[el.dataset.setin] = clamp(Number(el.value)/UNITS[state.units].f,0,500); refresh();
      }));
    },
  };

  /* ============================================================
     CUSTOM VEHICLE MODAL
     ============================================================ */
  function customCarModal(existing) {
    const c = existing || {};
    const f = (k, label, val, step) => `<label class="field">${label} (${state.units})<input type="number" step="${step||0.1}" data-cc="${k}" value="${val==null?'':(val*UNITS[state.units].f).toFixed(state.units==='cm'?0:1)}"></label>`;
    openModal(existing ? 'Edit custom vehicle' : 'Add a custom vehicle', `
      <div class="form-grid">
        <label class="field">Make<input type="text" data-cct="make" value="${esc(c.make||'')}" placeholder="e.g. Toyota"></label>
        <label class="field">Model<input type="text" data-cct="model" value="${esc(c.model||'')}" placeholder="e.g. Land Cruiser"></label>
        <label class="field">Generation / years<input type="text" data-cct="years" value="${esc(c.years||'')}" placeholder="e.g. 2024–present"></label>
        <label class="field">Body style<input type="text" data-cct="body" value="${esc(c.body||'')}" placeholder="e.g. SUV"></label>
        ${f('L','Length',c.L)}${f('W','Width',c.W)}${f('H','Height',c.H)}${f('WB','Wheelbase',c.WB)}
        ${f('GC','Ground clearance',c.GC)}${f('Lx','Max length (optional)',c.Lx)}${f('Wx','Max width (optional)',c.Wx)}${f('Hx','Max height (optional)',c.Hx)}
        <label class="field">Seats<input type="number" data-ccn="seats" value="${c.seats||5}" min="1"></label>
        <label class="field">Starting price ($)<input type="number" data-ccn="msrp" value="${c.msrp||''}" min="0" step="100"></label>
        <label class="field">Horsepower<input type="number" data-ccn="hp" value="${c.hp||''}" min="0"></label>
        <label class="field">Max towing (lb)<input type="number" data-ccn="tow" value="${c.tow||''}" min="0" step="100"></label>
      </div>
      <div class="note" style="margin-top:14px">Dimensions are entered in ${state.units}. Leave optional max fields blank to reuse the base value. Custom cars appear everywhere in the app, including Compare, Garage fit and the Library.</div>
      <div class="form-actions"><button class="btn" data-action="modal-close">Cancel</button>
        <button class="btn primary" data-action="custom-save" data-key="${esc(existing?existing.key:'')}">${existing?'Save changes':'Add vehicle'}</button></div>`);
  }
  function saveCustomCar(key) {
    const val = (s) => { const el = $('[data-cc="' + s + '"]'); return el && el.value !== '' ? Number(el.value) / UNITS[state.units].f : null; };
    const txt = (s) => ($('[data-cct="' + s + '"]')?.value || '').trim();
    const n = (s) => { const el = $('[data-ccn="' + s + '"]'); return el && el.value !== '' ? Number(el.value) : null; };
    if (!txt('make') || !txt('model') || !val('L') || !val('W') || !val('H')) { toast('Make, model, length, width and height are required', 'err'); return; }
    const old = key ? state.customCars.find(c=>c.key===key) : null;
    const rec = {
      id: old?.id || ('c' + Date.now()), key: old?.key || ('custom/' + Date.now()),
      make: txt('make'), model: txt('model'), name: txt('make') + ' ' + txt('model'),
      years: txt('years') || 'Custom', body: txt('body') || 'Custom', group: 'Custom',
      current: true, custom: true, gen: 'custom', family: null, seats: n('seats'),
      L: val('L'), W: val('W'), H: val('H'), WB: val('WB'), GC: val('GC'),
      Lx: val('Lx') ?? val('L'), Wx: val('Wx') ?? val('W'), Hx: val('Hx') ?? val('H'),
      cargo: null, msrp: n('msrp'), hp: n('hp'), tow: n('tow'),
      sideImg: old?.sideImg || null, frontImg: old?.frontImg || null,
      variants: old?.variants || [], towingTrims: old?.towingTrims || [], towingYear: null,
      placeholder: false,
    };
    if (old) Object.assign(old, rec); else state.customCars.push(rec);
    reindex(); save(); closeModal(); render(); toast('Custom vehicle saved', 'ok');
  }

  /* ============================================================
     EXPORT / IMPORT
     ============================================================ */
  function saveText(filename, content, filters) {
    if (DESKTOP) {
      DESKTOP.saveFile({ filename, content, filters: filters || [{ name: 'CSV', extensions: ['csv'] }, { name: 'All files', extensions: ['*'] }] })
        .then((r) => r.ok ? toast('Saved to ' + r.path, 'ok') : r.canceled ? null : toast('Save failed: ' + r.error, 'err'));
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
      a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('Downloaded ' + filename, 'ok');
    }
  }
  const csv = (rows) => rows.map((r) => r.map((c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
  function exportCurrent() {
    const rows = [];
    if (state.view === 'compare') {
      const cars = state.compare.keys.map(getCar).filter(Boolean);
      rows.push(['Metric', ...cars.map(c=>disp(c))]);
      [['Length (in)','L'],['Width (in)','W'],['Height (in)','H'],['Wheelbase (in)','WB'],['Ground clearance (in)','GC'],
       ['Cargo (cu ft)','cargo'],['MSRP (USD)','msrp'],['Horsepower','hp'],['Tow (lb)','tow'],['Seats','seats'],['Generation','years']]
        .forEach(([l,f])=>rows.push([l, ...cars.map(c=>c[f])]));
      saveText('carfitin-comparison.csv', csv(rows));
    } else if (state.view === 'garage') {
      const g = state.garage, c = getCar(g.carKey), R = garageCalc(c, g);
      rows.push(['Check','Spare (in)','Verdict','Note']);
      R.checks.forEach(x=>rows.push([x.title,x.spare.toFixed(1),x.verdict,x.desc]));
      rows.push([]);
      rows.push(['Garage setting','Value (in)']);
      Object.entries(g.dims).forEach(([k,v])=>rows.push([k,v]));
      saveText('carfitin-garage-fit.csv', csv(rows));
    } else if (state.view === 'cost') {
      const p = currentPrices();
      rows.push(['Vehicle','Generation','Powertrain','Efficiency','Yearly USD','Monthly USD','Per 100 mi USD','5-year USD']);
      state.cost.picks.forEach((x)=>{ const c=getCar(x.key); if(!c) return; const v=c.variants[x.vi]; if(!v) return; const y=yearlyCost(v,p,state.cost.miles);
        rows.push([disp(c),c.years,TYPE_LABEL[v.type]||v.type,v.mpg?v.mpg+' mpg':(v.kwh100||'')+' kWh/100mi',y==null?'':y.toFixed(2),y==null?'':(y/12).toFixed(2),y==null?'':(y/state.cost.miles*100).toFixed(2),y==null?'':(y*5).toFixed(2)]); });
      saveText('carfitin-cost.csv', csv(rows));
    } else if (state.view === 'towing') {
      rows.push(['Make','Model','Trim','Year','Tow rating (lb)']);
      TOW_MODELS.forEach(c=>c.towingTrims.forEach(t=>rows.push([c.make,c.model,t.trim,c.towingYear,t.lbs])));
      saveText('carfitin-towing.csv', csv(rows));
    } else if (state.view === 'library' || state.view === 'dashboard' || state.view === 'insights' || state.view === 'saved') {
      rows.push(['Make','Model','Generation','Years','Body','Group','Length (in)','Width (in)','Height (in)','Wheelbase (in)','Ground clearance (in)','Cargo (cu ft)','MSRP','HP','Tow (lb)','Seats','Favorite','Custom']);
      allCars().forEach(c=>rows.push([c.make,c.model,c.gen,c.years,c.body,c.group,c.L,c.W,c.H,c.WB,c.GC,c.cargo,c.msrp,c.hp,c.tow,c.seats,state.favorites.includes(c.key)?'yes':'',c.custom?'yes':'']));
      saveText('carfitin-database.csv', csv(rows));
    } else {
      toast('Nothing to export on this page');
    }
  }
  function exportWorkspace() {
    const data = JSON.stringify({ version: 2, favorites: state.favorites, customCars: state.customCars, savedComparisons: state.savedComparisons, garageProfiles: state.garageProfiles, settings: state.settings }, null, 2);
    saveText('carfitin-workspace.json', data, [{ name: 'JSON', extensions: ['json'] }]);
  }
  async function importWorkspace() {
    let text;
    if (DESKTOP) {
      const r = await DESKTOP.openFile({ filters: [{ name: 'JSON', extensions: ['json'] }] });
      if (!r) return; text = r.content;
    } else { toast('Import is available in the desktop app', 'err'); return; }
    try {
      const d = JSON.parse(text);
      state.favorites = d.favorites || [];
      state.customCars = d.customCars || [];
      state.savedComparisons = d.savedComparisons || [];
      state.garageProfiles = d.garageProfiles || [];
      state.settings = { ...state.settings, ...(d.settings || {}) };
      reindex(); save(); render(); toast('Workspace imported', 'ok');
    } catch (e) { toast('Invalid workspace file', 'err'); }
  }

  /* ============================================================
     COMMAND PALETTE
     ============================================================ */
  let palItems = [], palSel = 0;
  function paletteOpen() {
    $('#palette-overlay').hidden = false;
    $('#palette-input').value = '';
    paletteRender('');
    setTimeout(() => $('#palette-input').focus(), 20);
  }
  function paletteClose() { $('#palette-overlay').hidden = true; }
  function paletteRender(q) {
    const s = q.trim().toLowerCase();
    palItems = [];
    NAV.concat(NAV2).filter(n => !s || n.label.toLowerCase().includes(s) || n.sub.toLowerCase().includes(s))
      .forEach(n => palItems.push({ type:'nav', icon:n.icon, label:n.label, sub:n.sub, run:()=>navigate(n.id) }));
    if (!s || 'export current view'.includes(s)) palItems.push({ type:'cmd', icon:'i-download', label:'Export current view as CSV', sub:'Ctrl+E', run:exportCurrent });
    if (!s || 'print'.includes(s)) palItems.push({ type:'cmd', icon:'i-print', label:'Print / save as PDF', sub:'Ctrl+P', run:()=>doPrint() });
    if (!s || 'custom vehicle'.includes(s)) palItems.push({ type:'cmd', icon:'i-plus', label:'Add a custom vehicle', sub:'', run:()=>customCarModal() });
    pickerMatches(q).slice(0, 8).forEach(c => palItems.push({ type:'car', icon:'i-car', label:disp(c), sub:(c.variantShort || c.body || c.group) + ' · ' + c.years, run:()=>openDrawer(c) }));
    palSel = 0;
    $('#palette-results').innerHTML = palItems.length ? palItems.map((it,i)=>`<div class="pr-item ${i===0?'sel':''}" data-pi="${i}">${icon(it.icon)}<span>${esc(it.label)}</span><span class="pr-sub">${esc(it.sub)}</span></div>`).join('') : `<div class="picker-empty">Nothing found</div>`;
  }
  function paletteMove(d) {
    palSel = clamp(palSel + d, 0, palItems.length - 1);
    $$('#palette-results .pr-item').forEach((el,i)=>el.classList.toggle('sel', i===palSel));
    const el = $$('#palette-results .pr-item')[palSel]; if (el) el.scrollIntoView({ block:'nearest' });
  }
  function palettePick(i) { const it = palItems[i]; if (!it) return; paletteClose(); it.run(); }

  /* ============================================================
     GLOBAL ACTIONS
     ============================================================ */
  function setUnits(u) { state.units = u; save(); render(); }
  function setTheme(t) {
    state.theme = t; document.documentElement.dataset.theme = t;
    $('#theme-icon-use').setAttribute('href', t === 'dark' ? '#i-moon' : '#i-sun');
    save(); render();
  }
  function doPrint() { if (DESKTOP) DESKTOP.print(); else window.print(); }

  function handleAction(el) {
    const a = el.dataset.action;
    const key = el.dataset.key, i = Number(el.dataset.i);
    switch (a) {
      case 'goto': navigate(el.dataset.view); break;
      case 'open-car': openDrawer(getCar(key)); break;
      case 'gh-star': ghStar(el); break;
      case 'gh-share': ghShare(); break;
      case 'drawer-shot': {
        const img = $('#drawer-shot-img');
        if (img) img.src = el.dataset.src;
        $$('#drawer .shot-tabs .pill').forEach((b) => b.classList.toggle('active', b === el));
        const note = $('#drawer-shot-note');
        if (note) note.textContent = el.dataset.note || '';
        break;
      }
      case 'fav': {
        const idx = state.favorites.indexOf(key);
        if (idx >= 0) state.favorites.splice(idx, 1); else state.favorites.push(key);
        refresh(); toast(idx >= 0 ? 'Removed from favorites' : 'Added to favorites', 'ok'); break;
      }
      case 'add-to-compare': {
        if (!state.compare.keys.includes(key)) state.compare.keys.push(key);
        state.compare.keys = state.compare.keys.slice(0, 6);
        save(); navigate('compare'); toast('Added to comparison', 'ok'); break;
      }
      case 'garage-check': state.garage.carKey = key; closeDrawer(); save(); navigate('garage'); break;
      case 'cost-check': {
        const c = getCar(key); if (!c) break;
        state.cost.picks = [{ key, vi: 0 }]; save(); navigate('cost'); break;
      }
      case 'load-featured': {
        state.compare.keys = [firstCar('Toyota','RAV4').key, firstCar('Ford','F-150').key];
        save(); navigate('compare'); break;
      }
      case 'cmp-add': {
        const used = new Set(state.compare.keys);
        const next = allCars().find(c=>!used.has(c.key));
        if (next && state.compare.keys.length < 6) { state.compare.keys.push(next.key); refresh(); }
        break;
      }
      case 'cmp-remove': state.compare.keys.splice(i,1); if (!state.compare.keys.length) state.compare.keys.push(allCars()[0].key); refresh(); break;
      case 'cmp-swap': state.compare.keys.reverse(); refresh(); break;
      case 'cmp-overlay': state.compare.overlay = !state.compare.overlay; refresh(); break;
      case 'cmp-save': {
        const name = 'Comparison ' + (state.savedComparisons.length + 1) + ' · ' + state.compare.keys.length + ' cars';
        state.savedComparisons.push({ name, keys: [...state.compare.keys], date: new Date().toISOString() });
        refresh(); toast('Comparison saved', 'ok'); break;
      }
      case 'cmp-load': state.compare.keys = [...state.savedComparisons[i].keys]; save(); navigate('compare'); break;
      case 'cmp-delete': state.savedComparisons.splice(i,1); refresh(); break;
      case 'garage-preset': {
        const p = PRESETS.find(x=>x.id===el.dataset.id);
        state.garage.presetId = el.dataset.id;
        if (p) state.garage.dims = { depthIn:p.depthIn, widthIn:p.widthIn, doorWidthIn:p.doorWidthIn, doorHeightIn:p.doorHeightIn };
        refresh(); break;
      }
      case 'garage-save': {
        const name = 'Garage ' + (state.garageProfiles.length + 1);
        state.garageProfiles.push({ name, dims: { ...state.garage.dims }, presetId: state.garage.presetId,
          roofBox: state.garage.roofBox, roofIn: state.garage.roofIn, mirrorIn: state.garage.mirrorIn,
          nCars: state.garage.nCars, walkIn: state.garage.walkIn, swingIn: state.garage.swingIn });
        refresh(); toast('Garage profile saved', 'ok'); break;
      }
      case 'garage-load': {
        const p = state.garageProfiles[i]; if (!p) break;
        Object.assign(state.garage, { presetId:p.presetId, dims:{...p.dims}, roofBox:p.roofBox, roofIn:p.roofIn,
          mirrorIn:p.mirrorIn, nCars:p.nCars, walkIn:p.walkIn, swingIn:p.swingIn });
        save(); navigate('garage'); toast('Garage profile loaded', 'ok'); break;
      }
      case 'garage-delete': state.garageProfiles.splice(i,1); refresh(); break;
      case 'garage-find': garageFindModal(); break;
      case 'garage-pick': state.garage.carKey = key; closeModal(); save(); navigate('garage'); toast('Vehicle loaded into Garage fit', 'ok'); break;
      case 'cost-variant': state.cost.picks[i].vi = Number(el.dataset.vi); refresh(); break;
      case 'cost-remove': state.cost.picks.splice(i,1); refresh(); break;
      case 'cost-clear': state.cost.picks = []; refresh(); break;
      case 'tow-min': state.towing.min = Number(el.dataset.v); refresh(); break;
      case 'tow-open': state.towing.open = state.towing.open === key ? null : key; refresh(); break;
      case 'lib-reset': state.library = defaults().library; refresh(); break;
      case 'lib-more': state.library.limit += 60; refresh(); break;
      case 'custom-new': customCarModal(); break;
      case 'edit-custom': { const c = state.customCars.find(x=>x.key===key); if (c) { closeDrawer(); customCarModal(c); } break; }
      case 'delete-custom': {
        state.customCars = state.customCars.filter(x=>x.key!==key);
        state.favorites = state.favorites.filter(x=>x!==key);
        state.compare.keys = state.compare.keys.filter(x=>x!==key);
        reindex(); closeDrawer(); refresh(); toast('Custom vehicle deleted', 'ok'); break;
      }
      case 'custom-save': saveCustomCar(el.dataset.key || null); break;
      case 'modal-close': closeModal(); break;
      case 'export': exportCurrent(); break;
      case 'export-workspace': exportWorkspace(); break;
      case 'import-workspace': importWorkspace(); break;
      case 'print': doPrint(); break;
      case 'reset-workspace': {
        openModal('Reset workspace?', `<div class="note">This removes your favorites, custom vehicles, saved comparisons and garage profiles from this computer. The bundled vehicle database is not affected.</div>
          <div class="form-actions"><button class="btn" data-action="modal-close">Cancel</button>
          <button class="btn danger" data-action="confirm-reset">Yes, reset everything</button></div>`); break;
      }
      case 'confirm-reset': closeModal(); resetWorkspace(); break;
      case 'apply-defaults': state.cost.state = state.settings.defaultState; refresh(); toast('Applied to Cost tool', 'ok'); break;
      case 'open-source': if (DESKTOP) DESKTOP.openExternal(el.dataset.url); else window.open(el.dataset.url, '_blank'); break;
      default: break;
    }
  }

  function garageFindModal() {
    const g = state.garage;
    const fits = allCars().map(c=>({ c, R: garageCalc(c, g) }))
      .filter(x=>x.R.overall !== 'no')
      .sort((a,b)=>(b.c.Lx||b.c.L)-(a.c.Lx||a.c.L)).slice(0, 24);
    openModal('Vehicles that fit your garage', `
      <div class="note" style="margin-bottom:14px">${fits.length ? 'Showing the 24 longest matches' : 'No vehicle in the database passes every check'} for ${fmtLen(g.dims.depthIn)} × ${fmtLen(g.dims.widthIn)} with a ${fmtLen(g.dims.doorWidthIn)} × ${fmtLen(g.dims.doorHeightIn)} door.</div>
      ${fits.map(x=>`<div class="rank-row"><span class="rk">${x.R.overall==='ok'?'✓':'~'}</span>
        <span class="rn"><b>${esc(disp(x.c))}</b> <span class="muted small">· ${esc(x.c.years)}</span></span>
        <span class="rv">${fmtLen(x.c.Lx||x.c.L)}</span>
        <button class="btn sm" data-action="garage-pick" data-key="${esc(x.c.key)}">Select</button></div>`).join('')}
      <div class="form-actions"><button class="btn" data-action="modal-close">Close</button></div>`);
  }

  /* ============================================================
     GITHUB REPO CARD
     ============================================================ */
  const REPO = { owner: 'mrbusy1', name: 'carfitin' };
  const REPO_URL = `https://github.com/${REPO.owner}/${REPO.name}`;

  function ghPaint(stars) {
    const el = $('#gh-stars em');
    if (el) el.textContent = stars == null ? '—' : (stars >= 1000 ? (stars / 1000).toFixed(1) + 'k' : String(stars));
  }

  function ghLoadStats() {
    if (!DESKTOP || !DESKTOP.repo) { ghPaint(null); return; }
    DESKTOP.repo().then((r) => {
      ghPaint(r && typeof r.stars === 'number' ? r.stars : null);
      if (r && r.stars > 0) {
        const badge = $('#gh-stars');
        if (badge) badge.title = `${r.stars} ${r.stars === 1 ? 'star' : 'stars'} · ${r.forks} ${r.forks === 1 ? 'fork' : 'forks'} on GitHub`;
      }
    }).catch(() => ghPaint(null));
  }

  async function ghShare() {
    const text = 'Carfitin — offline car size, garage fit, cost and towing desktop app';
    try {
      if (DESKTOP && DESKTOP.copy) await DESKTOP.copy(REPO_URL);
      else if (navigator.clipboard) await navigator.clipboard.writeText(REPO_URL);
      toast('Repo link copied — paste it anywhere', 'ok');
    } catch (_) {
      toast(REPO_URL, 'ok');
    }
    if (navigator.share) {
      try { await navigator.share({ title: 'Carfitin', text, url: REPO_URL }); } catch (_) { /* dismissed */ }
    }
  }

  function ghStar(el) {
    if (DESKTOP && DESKTOP.openExternal) DESKTOP.openExternal(REPO_URL);
    else window.open(REPO_URL, '_blank', 'noopener');
    if (el) el.classList.add('starred');
    toast('Opened GitHub — hit Star to support the project', 'ok');
  }


  function applyStatic() {
    document.documentElement.classList.toggle('is-electron', !!DESKTOP);
    document.documentElement.dataset.theme = state.theme;
    $('#theme-icon-use').setAttribute('href', state.theme === 'dark' ? '#i-moon' : '#i-sun');
    $('#unit-switch').innerHTML = Object.keys(UNITS).map(u=>`<button data-u="${u}">${{in:'in',cm:'cm',ft:'ft',m:'m'}[u]}</button>`).join('');
    $('#footer-version').textContent = 'Carfitin v' + META.version + (DESKTOP ? '' : ' · browser mode');
    if (DESKTOP) DESKTOP.info().then(i => { $('#footer-version').textContent = 'Carfitin v' + i.version + ' · Electron ' + i.electron; }).catch(() => {});
  }

  function wire() {
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]');
      if (el) { e.preventDefault(); e.stopPropagation(); handleAction(el); return; }
      const u = e.target.closest('#unit-switch button');
      if (u) { setUnits(u.dataset.u); return; }
      const tb = e.target.closest('[data-tb]');
      if (tb) { if (tb.dataset.tb === 'units') setUnits(Object.keys(UNITS)[(Object.keys(UNITS).indexOf(state.units)+1)%4]); else setTheme(state.theme==='dark'?'light':'dark'); return; }
      const win = e.target.closest('[data-win]');
      if (win && DESKTOP) { DESKTOP.windowAction(win.dataset.win); return; }
      const opt = e.target.closest('.picker-opt');
      if (opt) {
        const box = opt.closest('.car-picker');
        handlePick(box.dataset.picker, box.dataset.arg, opt.dataset.key);
        return;
      }
      const pi = e.target.closest('.pr-item');
      if (pi) { palettePick(Number(pi.dataset.pi)); return; }
    });

    // Picker behaviour
    document.addEventListener('focusin', (e) => {
      if (e.target.matches('.car-picker-input')) {
        const box = e.target.closest('.car-picker');
        showPicker(box, '');
        $$('.picker-list').forEach(l => { if (l !== $('.picker-list', box)) l.hidden = true; });
      }
    });
    document.addEventListener('input', (e) => {
      if (e.target.matches('.car-picker-input')) showPicker(e.target.closest('.car-picker'), e.target.value);
      if (e.target.id === 'palette-input') paletteRender(e.target.value);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.car-picker')) $$('.picker-list').forEach(l => l.hidden = true);
    });

    // Buttons outside views
    $('#btn-export').addEventListener('click', exportCurrent);
    $('#btn-print').addEventListener('click', doPrint);
    $('#palette-trigger').addEventListener('click', paletteOpen);
    $('#modal-close').addEventListener('click', closeModal);
    $('#modal-overlay').addEventListener('click', (e) => { if (e.target.id === 'modal-overlay') closeModal(); });
    $('#drawer-close').addEventListener('click', closeDrawer);
    $('#drawer-backdrop').addEventListener('click', closeDrawer);
    $('#palette-overlay').addEventListener('click', (e) => { if (e.target.id === 'palette-overlay') paletteClose(); });

    document.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); paletteOpen(); return; }
      if (ctrl && e.key.toLowerCase() === 'e') { e.preventDefault(); exportCurrent(); return; }
      if (ctrl && e.key.toLowerCase() === 'p') { e.preventDefault(); doPrint(); return; }
      if (ctrl && e.key.toLowerCase() === 'u') { e.preventDefault(); setUnits(Object.keys(UNITS)[(Object.keys(UNITS).indexOf(state.units)+1)%4]); return; }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); setTheme(state.theme==='dark'?'light':'dark'); return; }
      if (ctrl && e.altKey && /^[1-9]$/.test(e.key)) { e.preventDefault(); navigate(NAV.concat(NAV2)[Number(e.key)-1].id); return; }
      if (e.key === 'Escape') { paletteClose(); closeModal(); closeDrawer(); $$('.picker-list').forEach(l=>l.hidden=true); return; }
      if (!$('#palette-overlay').hidden) {
        if (e.key === 'ArrowDown') { e.preventDefault(); paletteMove(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); paletteMove(-1); }
        else if (e.key === 'Enter') { e.preventDefault(); palettePick(palSel); }
      }
    });

    if (DESKTOP) {
      DESKTOP.on('menu:export', (k) => k === 'json' ? exportWorkspace() : exportCurrent());
      DESKTOP.on('menu:print', doPrint);
      DESKTOP.on('menu:palette', paletteOpen);
      DESKTOP.on('menu:units', () => setUnits(Object.keys(UNITS)[(Object.keys(UNITS).indexOf(state.units)+1)%4]));
      DESKTOP.on('menu:theme', () => setTheme(state.theme==='dark'?'light':'dark'));
      DESKTOP.on('menu:navigate', (id) => navigate(id));
    }
  }

  /* ---------------- boot ---------------- */
  seed();
  applyStatic();
  wire();
  render();
  save();
  ghLoadStats();
})();
