/* Interaction sweep: exercises feature actions and reports any runtime error.
   Run: node_modules/electron/dist/electron.exe tools/deep_test.js
   (env ELECTRON_RUN_AS_NODE must be unset) */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

app.disableHardwareAcceleration();
const ROOT = path.join(__dirname, '..');
ipcMain.handle('app:info', () => ({ version: '3.0.0', electron: process.versions.electron }));
ipcMain.handle('window:ismaximized', () => false);
// Offline stub for the sidebar repo card so the harness never needs the network.
ipcMain.handle('gh:repo', () => ({ repo: 'mrbusy1/carfitin', url: 'https://github.com/mrbusy1/carfitin', stars: 0, forks: 0, stale: true }));
ipcMain.handle('clipboard:write', () => ({ ok: true }));
let lastSaved = null;
ipcMain.handle('file:save', async (_e, opts) => { lastSaved = opts; return { ok: false, canceled: true }; });
ipcMain.handle('file:openDialog', async () => null);
ipcMain.on('app:print', () => {});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STEPS = [
  ['dashboard', '[data-action="goto"][data-view="compare"]'],
  ['compare', '[data-action="cmp-add"]'],
  ['compare', '[data-action="cmp-add"]'],
  ['compare', '[data-action="cmp-add"]'],
  ['compare', '[data-action="cmp-overlay"]'],
  ['compare', '[data-action="cmp-swap"]'],
  ['compare', '[data-action="cmp-save"]'],
  ['compare', '[data-action="cmp-remove"]'],
  ['compare', '[data-action="export"]'],
  ['compare', '[data-action="print"]'],
  ['garage', '[data-action="garage-preset"][data-id="three-car"]'],
  ['garage', '[data-action="garage-find"]'],
  ['garage', '[data-action="garage-pick"]'],
  ['garage', '[data-action="garage-save"]'],
  ['garage', '[data-action="garage-load"]'],
  ['garage', '[data-action="garage-delete"]'],
  ['cost', '[data-action="cost-remove"]'],
  ['cost', '[data-action="cost-clear"]'],
  ['cost', '[data-action="apply-defaults"]'],
  ['towing', '[data-action="tow-min"][data-v="5000"]'],
  ['towing', '[data-action="tow-open"]'],
  ['library', '[data-action="lib-more"]'],
  ['library', '[data-action="lib-reset"]'],
  ['library', '[data-action="open-car"]'],
  ['library', '[data-action="fav"]'],
  ['library', '[data-action="add-to-compare"]'],
  ['library', '[data-action="garage-check"]'],
  ['library', '[data-action="cost-check"]'],
  ['library', '[data-action="custom-new"]'],
  ['insights', '[data-action="open-car"]'],
  ['saved', '[data-action="cmp-load"]'],
  ['saved', '[data-action="cmp-delete"]'],
  ['saved', '[data-action="export-workspace"]'],
  ['settings', '[data-action="open-source"]'],
];

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 1000,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  const errs = [];
  win.webContents.on('page-error', (_e, m) => errs.push('PAGE: ' + m));
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2 && !msg.includes('Security Warning')) errs.push('CONSOLE: ' + msg);
  });
  const js = (code) => win.webContents.executeJavaScript(code);
  await win.loadFile(path.join(ROOT, 'index.html'));
  await js('localStorage.clear(); location.reload(); true');
  await sleep(1000);

  let failures = 0;
  for (let i = 0; i < STEPS.length; i++) {
    const [view, sel] = STEPS[i];
    const r = await js(`(() => {
      try {
        document.querySelector('.nav-item[data-view="${view}"]')?.click();
        const el = document.querySelector(${JSON.stringify(sel)});
        if (!el) return 'SKIP(no element)';
        el.click();
        return 'ok:' + document.querySelector('#view').innerHTML.length;
      } catch (e) { return 'ERROR: ' + e.message; }
    })()`);
    await sleep(90);
    if (String(r).startsWith('ERROR')) { failures++; console.log('  FAIL', i, view, sel, r); }
  }
  console.log('steps run:', STEPS.length, '| failures:', failures);

  // Custom-car lifecycle: create, open, edit, delete.
  const custom = await js(`(() => {
    const out = [];
    try {
      document.querySelector('[data-action="custom-new"]')?.click()
        || document.querySelector('#btn-export') && null;
      // modal can be opened from the dashboard quick action too
      if (document.querySelector('#modal-overlay').hidden) {
        document.querySelector('.nav-item[data-view="library"]')?.click();
        document.querySelector('[data-action="custom-new"]')?.click();
      }
      const set = (s, v) => { const el = document.querySelector(s); if (el) { el.value = v; el.dispatchEvent(new Event('input', {bubbles:true})); } };
      set('[data-cct="make"]', 'Test');
      set('[data-cct="model"]', 'Wagon');
      set('[data-cct="years"]', '2026');
      set('[data-cc="L"]', '190');
      set('[data-cc="W"]', '75');
      set('[data-cc="H"]', '65');
      out.push('filled');
      document.querySelector('[data-action="custom-save"]')?.click();
      out.push('saved, custom cars in state: ' + (JSON.parse(localStorage.getItem('carfitin.desktop.v3')||'{}').customCars||[]).length);
      document.querySelector('[data-action="open-car"]')?.click();
      out.push('drawer: ' + document.querySelector('#drawer-title').textContent);
      document.querySelector('[data-action="edit-custom"]')?.click();
      document.querySelector('[data-action="custom-save"]')?.click();
      out.push('edited');
      document.querySelector('[data-action="open-car"]')?.click();
      document.querySelector('[data-action="delete-custom"]')?.click();
      out.push('deleted, remaining: ' + (JSON.parse(localStorage.getItem('carfitin.desktop.v3')||'{}').customCars||[]).length);
    } catch (e) { out.push('ERROR: ' + e.message + ' ' + e.stack); }
    return out;
  })()`);
  console.log('\ncustom car lifecycle:', custom);
  if (custom.some((x) => String(x).startsWith('ERROR'))) failures++;

  // Every unit + theme combination re-renders cleanly.
  const unitRenders = await js(`(() => {
    const out = [];
    for (const u of ['in','cm','ft','m']) {
      document.querySelector('#unit-switch button[data-u="'+u+'"]')?.click();
      out.push(u + ':' + document.querySelector('#view').innerHTML.length);
    }
    for (const t of ['light','dark']) {
      document.querySelector('[data-tb="theme"]')?.click();
      out.push(document.documentElement.dataset.theme + ':' + document.querySelector('#view').innerHTML.length);
    }
    return out;
  })()`);
  console.log('unit/theme renders:', unitRenders.join(' '));

  // Towing data integrity: ratings are stored once per model but copied onto
  // every body variant. The view + export must expose only the canonical set.
  await js('localStorage.clear(); location.reload(); true');
  await sleep(1000);
  const tow = await js(`(() => {
    document.querySelector('.nav-item[data-view="towing"]')?.click();
    const rows = [...document.querySelectorAll('[data-action="tow-open"]')];
    const labels = rows.map(r => r.querySelector('b')?.textContent || '');
    const text = document.querySelector('#view').textContent;
    document.querySelector('[data-action="export"]')?.click();
    return {
      models: rows.length,
      uniqueLabels: new Set(labels).size,
      statsOk: text.includes('1,530') && text.includes('174'),
      first: labels[0] || ''
    };
  })()`);
  await sleep(350);
  const csvLines = (lastSaved && lastSaved.filename === 'carfitin-towing.csv')
    ? lastSaved.content.trim().split(/\r?\n/).length : -1;
  console.log('\ntowing integrity:', JSON.stringify(tow), '| csv lines:', csvLines);
  const towOk = tow.models === 174 && tow.uniqueLabels === 174 && tow.statsOk && csvLines === 1531;
  if (!towOk) { failures++; console.log('  FAIL towing counts (expected 174 unique models / 1531 CSV lines)'); }

  console.log('\npage/console errors:', errs.length ? errs : 'none');
  if (errs.length) failures++;
  console.log('DEEP TEST:', failures ? 'FAIL' : 'PASS');
  app.exit(failures ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
