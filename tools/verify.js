/* Headless smoke test for the CarRuler Desktop renderer.
   Run: npx electron tools/verify.js
   It opens a hidden window, walks every view, and reports console errors. */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

app.disableHardwareAcceleration();
const errors = [];
ipcMain.handle('app:info', () => ({ version: '2.0.0', electron: process.versions.electron }));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 900,
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.on('console-message', (_e, level, msg) => {
    if (level >= 2 && !msg.includes('Security Warning')) errors.push('CONSOLE: ' + msg);
  });
  win.webContents.on('page-error', (_e, msg) => errors.push('PAGE ERROR: ' + msg));

  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await new Promise((r) => setTimeout(r, 800));

  const result = await win.webContents.executeJavaScript(`(() => {
    const out = { cars: (window.CR_DATA && window.CR_DATA.cars.length) || 0, views: {}, errors: [] };
    const ids = Array.from(document.querySelectorAll('.nav-item')).map(n => n.dataset.view);
    out.navCount = ids.length;
    for (const id of ids) {
      try {
        const n = document.querySelector('.nav-item[data-view="' + id + '"]');
        n.click();
        const v = document.getElementById('view');
        out.views[id] = { html: v.innerHTML.length, text: (v.innerText || '').slice(0, 72) };
      } catch (e) { out.errors.push(id + ': ' + e.message); }
    }
    out.footer = document.querySelector('.app-footer').innerText.trim();
    return out;
  })()`);

  console.log('cars:', result.cars);
  console.log('nav items:', result.navCount);
  for (const [k, v] of Object.entries(result.views)) console.log('  view', k.padEnd(10), v.html, 'chars |', v.text.replace(/\n/g, ' / '));
  if (result.errors.length) console.log('RENDER ERRORS:', result.errors);
  const actions = await win.webContents.executeJavaScript(`(() => {
    const log = [], errs = [];
    const go = id => { const n = document.querySelector('.nav-item[data-view="' + id + '"]'); if (n) n.click(); };
    const click = sel => { const e = document.querySelector(sel); if (!e) { errs.push('missing ' + sel); return null; } e.click(); return document.getElementById('view').innerHTML.length; };
    const change = (sel, val) => { const e = document.querySelector(sel); if (!e) { errs.push('missing ' + sel); return; } e.value = val; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };
    try {
      go('compare');
      log.push(['add car', click('[data-action="cmp-add"]')]);
      log.push(['overlay', click('[data-action="cmp-overlay"]')]);
      log.push(['swap', click('[data-action="cmp-swap"]')]);
      log.push(['save comparison', click('[data-action="cmp-save"]')]);
      log.push(['remove', click('[data-action="cmp-remove"]')]);
      go('garage');
      log.push(['garage preset', click('[data-action="garage-preset"][data-id="one-car"]')]);
      log.push(['find cars modal', click('[data-action="garage-find"]')]);
      log.push(['modal body len', document.getElementById('modal-body').innerHTML.length]);
      click('[data-action="modal-close"]');
      log.push(['save garage', click('[data-action="garage-save"]')]);
      go('cost');
      change('[data-cost="state"]', 'CA');
      log.push(['cost state CA', document.getElementById('view').innerHTML.length]);
      change('[data-cost="miles"]', '20000');
      log.push(['cost miles', document.getElementById('view').innerHTML.length]);
      go('towing');
      log.push(['tow min', click('[data-action="tow-min"][data-v="5000"]')]);
      log.push(['tow open', click('[data-action="tow-open"]')]);
      go('library');
      change('[data-lib="q"]', 'RAV4');
      log.push(['library search', document.getElementById('view').innerText.slice(0, 80)]);
      go('insights');
      go('settings');
      change('[data-set="units"]', 'cm');
      log.push(['units cm', document.getElementById('tb-units').textContent]);
      change('[data-set="theme"]', 'light');
      log.push(['theme', document.documentElement.dataset.theme]);
      change('[data-set="theme"]', 'dark');
      change('[data-set="units"]', 'in');
      go('saved');
      log.push(['saved view', document.getElementById('view').innerHTML.length]);
      go('dashboard');
      click('#palette-trigger');
      const pin = document.getElementById('palette-input');
      pin.value = 'camry'; pin.dispatchEvent(new Event('input', { bubbles: true }));
      log.push(['palette results', document.querySelectorAll('.pr-item').length]);
      click('[data-action="modal-close"]');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    } catch (e) { errs.push('EXCEPTION: ' + e.message + ' ' + e.stack); }
    return { log, errs };
  })()`);
  console.log('--- interactions ---');
  actions.log.forEach(([k, v]) => console.log('  ', k.padEnd(20), String(v).replace(/\n/g, ' / ').slice(0, 90)));
  if (actions.errs.length) console.log('ACTION ERRORS:', actions.errs);
  console.log('footer:', result.footer.replace(/\n/g, ' | '));
  console.log('console/page errors:', errors.length ? errors : 'none');
  const bad = errors.length || result.errors.length || actions.errs.length || result.cars < 700 ||
    Object.values(result.views).some((v) => v.html < 1000);
  app.exit(bad ? 1 : 0);
});
