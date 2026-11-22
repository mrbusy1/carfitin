/* End-to-end smoke test for the PACKAGED CarRuler Desktop.exe.
   Launches the real executable with remote debugging, then inspects the live
   renderer over the Chrome DevTools Protocol. No extra dependencies. */
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const EXE = path.join(ROOT, 'dist', 'win-unpacked', 'CarRuler Desktop.exe');
const PORT = 9333;
const BASE = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function findPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`${BASE}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page) return page;
    } catch (_) { /* not up yet */ }
    await sleep(400);
  }
  throw new Error('Renderer page never appeared on the debug port');
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.errors = []; }
  static async connect(url) {
    const ws = new WebSocket(url);
    const c = new CDP(ws);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && c.pending.has(m.id)) {
        const { res, rej } = c.pending.get(m.id);
        c.pending.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        c.errors.push(m.params.exceptionDetails.text + ' ' +
          (m.params.exceptionDetails.exception?.description || ''));
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        c.errors.push('console.error: ' + m.params.args.map((a) => a.value || a.description).join(' '));
      }
    };
    await c.send('Runtime.enable');
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 15000);
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
    return r.result.value;
  }
}

(async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], { env, stdio: 'ignore' });
  let cdp;
  try {
    const page = await findPage();
    console.log('renderer:', page.url);
    cdp = await CDP.connect(page.webSocketDebuggerUrl);
    await sleep(1200);

    const base = JSON.parse(await cdp.eval(`JSON.stringify({
      title: document.title,
      footer: (document.querySelector('.app-footer')?.innerText || '').replace(/\\s+/g,' ').trim(),
      nav: [...document.querySelectorAll('#nav .nav-item, #nav2 .nav-item')].map(n=>n.innerText.trim()),
      cars: window.CR_DATA?.cars?.length || 0,
      states: window.CR_DATA?.states?.length || 0,
      towModels: window.CR_DATA?.cars?.filter(c=>c.towingTrims?.length).length || 0,
      powertrains: window.CR_DATA?.cars?.reduce((n,c)=>n+(c.variants?.length||0),0) || 0,
      imagePaths: window.CR_DATA?.cars?.filter(c=>c.sideImg).length || 0,
      viewLen: document.querySelector('#view')?.innerHTML.length || 0,
      imgs: document.querySelectorAll('#view img').length,
      brokenImgs: [...document.querySelectorAll('#view img')].filter(i=>i.complete && i.naturalWidth===0).length
    })`));
    console.log('\n--- INITIAL STATE ---');
    console.log(JSON.stringify(base, null, 2));

    // Click through every module and record render size.
    const views = {};
    const ids = ['dashboard', 'compare', 'garage', 'cost', 'towing', 'library', 'insights', 'saved', 'settings'];
    for (const id of ids) {
      await cdp.eval(`document.querySelector('[data-view="${id}"]')?.click(); true`);
      await sleep(260);
      views[id] = await cdp.eval(`document.querySelector('#view').innerHTML.length`);
    }
    console.log('\n--- VIEW RENDER SIZES ---');
    console.log(JSON.stringify(views, null, 2));

    // Verify the offline car artwork really resolves from inside app.asar.
    await cdp.eval(`document.querySelector('[data-view="library"]')?.click(); true`);
    await sleep(700);
    const art = JSON.parse(await cdp.eval(`JSON.stringify({
      total: document.querySelectorAll('#view img').length,
      broken: [...document.querySelectorAll('#view img')].filter(i=>i.complete && i.naturalWidth===0).length,
      loaded: [...document.querySelectorAll('#view img')].filter(i=>i.complete && i.naturalWidth>0).length,
      sample: document.querySelector('#view img')?.currentSrc || ''
    })`));
    console.log('\n--- OFFLINE ARTWORK ---');
    console.log(JSON.stringify(art, null, 2));

    // Interaction checks: units toggle, theme toggle, command palette, search.
    const interactions = JSON.parse(await cdp.eval(`(() => {
      const out = {};
      const btn = document.querySelector('[data-tb="units"]');
      const before = btn?.innerText.trim();
      btn?.click();
      out.unitsBefore = before;
      out.unitsAfter = document.querySelector('[data-tb="units"]')?.innerText.trim();
      out.unitsChanged = out.unitsBefore !== out.unitsAfter &&
        ['IN','CM','FT','M'].includes(out.unitsBefore) && ['IN','CM','FT','M'].includes(out.unitsAfter);
      const themeBefore = document.documentElement.dataset.theme;
      document.querySelector('[data-tb="theme"]')?.click();
      out.themeToggle = themeBefore + ' -> ' + document.documentElement.dataset.theme;
      document.querySelector('[data-tb="theme"]')?.click();
      document.querySelector('#palette-trigger')?.click();
      out.paletteOpen = !document.querySelector('#palette-overlay').hidden;
      const inp = document.querySelector('#palette-input');
      inp.value = 'civic'; inp.dispatchEvent(new Event('input', {bubbles:true}));
      out.paletteResults = document.querySelectorAll('#palette-results .pr-item').length;
      out.paletteFirst = document.querySelector('#palette-results .pr-item')?.innerText.trim() || '';
      document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}));
      return JSON.stringify(out);
    })()`));
    console.log('\n--- INTERACTIONS ---');
    console.log(JSON.stringify(interactions, null, 2));

    // The packaged build must ship the deduplicated towing dataset.
    await cdp.eval(`document.querySelector('[data-view="towing"]')?.click(); true`);
    await sleep(300);
    const tow = JSON.parse(await cdp.eval(`(() => {
      const rows = [...document.querySelectorAll('[data-action="tow-open"]')];
      const text = document.querySelector('#view').textContent;
      return JSON.stringify({
        models: rows.length,
        unique: new Set(rows.map(r => r.querySelector('b')?.textContent)).size,
        statsOk: text.includes('1,569') && text.includes('172')
      });
    })()`));
    console.log('\n--- TOWING INTEGRITY (packaged) ---');
    console.log(JSON.stringify(tow, null, 2));

    const errs = cdp.errors.filter((e) => !/favicon/i.test(e));
    console.log('\n--- RUNTIME ERRORS ---');
    console.log(errs.length ? errs : 'none');

    const ok = base.footer.includes('Design and developed by') && base.footer.includes('Mr.Busy') &&
      base.nav.length >= 9 && base.cars > 700 && base.states >= 50 &&
      base.powertrains > 600 && base.towModels > 100 && base.imagePaths > 700 &&
      Object.values(views).every((n) => n > 1000) && errs.length === 0 &&
      base.brokenImgs === 0 && art.broken === 0 && art.loaded > 0 &&
      interactions.unitsChanged && interactions.paletteResults > 0 &&
      tow.models === 172 && tow.unique === 172 && tow.statsOk;
    console.log('\nRESULT:', ok ? 'PASS' : 'FAIL');
    if (!ok) process.exitCode = 1;
  } catch (e) {
    console.error('VERIFY ERROR:', e.message);
    process.exitCode = 1;
  } finally {
    if (cdp) try { cdp.ws.close(); } catch (_) {}
    child.kill();
  }
})();
