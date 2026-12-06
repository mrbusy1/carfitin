/* Full DOM/layout audit of every view across units, themes and window sizes.
   Run: node_modules/electron/dist/electron.exe tools/audit.js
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

const views = ['dashboard', 'compare', 'garage', 'cost', 'towing', 'library', 'insights', 'saved', 'settings'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AUDIT = `(() => {
  const out = { overflow: [], brokenImgs: [], distorted: [], clippedNums: [], clippedBoxes: [], dupIds: [], zeroCards: [] };
  const view = document.querySelector('#view');
  if (view.scrollWidth > view.clientWidth + 2) out.overflow.push('#view ' + view.scrollWidth + '>' + view.clientWidth);

  document.querySelectorAll('#view img').forEach((im) => {
    if (im.complete && im.naturalWidth === 0) out.brokenImgs.push(im.getAttribute('src'));
  });

  document.querySelectorAll('.scale-bar').forEach((b, i) => {
    const r = b.getBoundingClientRect();
    const im = b.querySelector('img');
    if (im && im.complete && im.naturalWidth > 0 && r.height > 0) {
      const barAr = r.width / r.height;
      const imgAr = im.naturalWidth / im.naturalHeight;
      if (Math.abs(barAr - imgAr) / imgAr > 0.06) out.distorted.push(i + ': bar ' + barAr.toFixed(2) + ' vs img ' + imgAr.toFixed(2));
    }
    const n = b.querySelector('.scale-num');
    if (n) {
      const nr = n.getBoundingClientRect();
      if (nr.right > r.right + 1 || nr.left < r.left - 1 || nr.top < r.top - 1) out.clippedNums.push(i);
    }
  });

  document.querySelectorAll('#view .card, #view .stat, #view .car-slot, #view .quick').forEach((el) => {
    const cs = getComputedStyle(el);
    if (el.scrollHeight > el.clientHeight + 6 && cs.overflowY === 'hidden')
      out.clippedBoxes.push((el.className || '?') + ' ' + el.scrollHeight + '>' + el.clientHeight);
    const r = el.getBoundingClientRect();
    if (r.height < 4 || r.width < 4) out.zeroCards.push(el.className || '?');
    if (r.right > window.innerWidth + 2) out.overflow.push((el.className || '?') + ' right=' + Math.round(r.right));
  });

  const seen = new Set();
  document.querySelectorAll('[id]').forEach((el) => {
    if (seen.has(el.id)) out.dupIds.push(el.id); else seen.add(el.id);
  });
  return out;
})()`;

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
  await sleep(1100);

  let problems = 0;
  async function pass(label, width, height, setup) {
    win.setSize(width, height);
    await js('localStorage.clear(); location.reload(); true');
    await sleep(850);
    if (setup) { await js(setup); await sleep(350); }
    console.log('\n===== ' + label + ' (' + width + 'x' + height + ') =====');
    for (const v of views) {
      await js(`document.querySelector('.nav-item[data-view="${v}"]')?.click(); true`);
      await sleep(260);
      const a = await js(AUDIT);
      const keys = Object.keys(a).filter((k) => a[k].length);
      problems += keys.reduce((n, k) => n + a[k].length, 0);
      if (keys.length) {
        console.log('[' + v + '] ISSUES');
        keys.forEach((k) => console.log('  ' + k + ': ' + JSON.stringify(a[k].slice(0, 6)) + (a[k].length > 6 ? ' (+' + (a[k].length - 6) + ')' : '')));
      } else console.log('[' + v + '] clean');
    }
  }

  await pass('default dark / inches', 1440, 1000, null);
  await pass('centimetres + light theme, narrow window', 1100, 780,
    `document.querySelector('#unit-switch button[data-u="cm"]')?.click();
     document.querySelector('[data-tb="theme"]')?.click(); true`);
  await pass('feet + 6-car compare with overlay', 1440, 1000,
    `document.querySelector('#unit-switch button[data-u="ft"]')?.click();
     document.querySelector('.nav-item[data-view="compare"]')?.click();
     for (let i=0;i<4;i++) document.querySelector('[data-action="cmp-add"]')?.click();
     document.querySelector('[data-action="cmp-overlay"]')?.click(); true`);
  await pass('metres', 1280, 900,
    `document.querySelector('#unit-switch button[data-u="m"]')?.click(); true`);

  console.log('\npage/console errors:', errs.length ? errs : 'none');
  console.log('TOTAL LAYOUT ISSUES:', problems);
  app.exit(problems || errs.length ? 1 : 0);
}).catch((e) => { console.error(e); app.exit(2); });
