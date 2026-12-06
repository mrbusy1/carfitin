/* Render every view to PNG using Electron's own capture API.
   Run: node_modules/electron/dist/electron.exe tools/shoot.js
   (env ELECTRON_RUN_AS_NODE must be unset) */
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

app.disableHardwareAcceleration();
const ROOT = path.join(__dirname, '..');
const OUT = process.env.SHOOT_OUT ? path.resolve(process.env.SHOOT_OUT) : path.join(ROOT, '_research', 'shots');
fs.mkdirSync(OUT, { recursive: true });
ipcMain.handle('app:info', () => ({ version: '3.0.0', electron: process.versions.electron }));
ipcMain.handle('window:ismaximized', () => false);
// Offline stub for the sidebar repo card so the harness never needs the network.
ipcMain.handle('gh:repo', () => ({ repo: 'mrbusy1/carfitin', url: 'https://github.com/mrbusy1/carfitin', stars: 0, forks: 0, stale: true }));
ipcMain.handle('clipboard:write', () => ({ ok: true }));

const views = process.argv[2]
  ? [process.argv[2]]
  : ['dashboard', 'compare', 'garage', 'cost', 'towing', 'library', 'insights', 'saved', 'settings'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false, width: 1440, height: 1000,
    webPreferences: { preload: path.join(ROOT, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  const errs = [];
  win.webContents.on('page-error', (_e, m) => errs.push(m));
  await win.loadFile(path.join(ROOT, 'index.html'));
  await win.webContents.executeJavaScript('localStorage.clear(); location.reload(); true');
  await sleep(900);
  // Hidden windows throttle the compositor, so entry animations can be stuck at
  // opacity 0 when the frame is captured. Kill them for deterministic shots.
  await win.webContents.insertCSS('*,*::before,*::after{animation:none !important;transition:none !important}');

  if (process.env.SHOOT_SETUP) {
    await win.webContents.executeJavaScript(process.env.SHOOT_SETUP);
    await sleep(450);
  }

  for (const v of views) {
    const info = await win.webContents.executeJavaScript(`(() => {
      document.querySelector('.nav-item[data-view="${v}"]')?.click();
      document.querySelector('#view-scroll').scrollTop = Number(${JSON.stringify(process.argv[3] || '0')});
      return document.querySelector('#crumb-section').textContent + ' | ' +
        (document.querySelector('#view h1')?.textContent || '') + ' | ' +
        'palette:' + document.querySelector('#palette-overlay').hidden + ' modal:' + document.querySelector('#modal-overlay').hidden;
    })()`);
    console.log('  state:', info);
    await sleep(1100);
    try {
      await win.webContents.capturePage(); // hidden windows lag one composited frame
      await sleep(250);
      const img = await win.webContents.capturePage();
      const file = path.join(OUT, v + '.png');
      fs.writeFileSync(file, img.toPNG());
      console.log(v, '->', Math.round(fs.statSync(file).size / 1024) + ' KB');
    } catch (e) { console.log(v, 'CAPTURE FAILED', e.message); }
  }
  console.log('page errors:', errs.length ? errs : 'none');
  app.exit(0);
}).catch((e) => { console.error(e); app.exit(1); });
