/* Carfitin - Electron main process */
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const DEV = process.argv.includes('--dev');
const STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');
let win = null;

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (s && s.width > 700 && s.height > 500) return s;
  } catch (_) { /* first run */ }
  return { width: 1440, height: 900, x: undefined, y: undefined, maximized: false };
}

function saveState() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getBounds();
    const s = { ...b, maximized: win.isMaximized() };
    fs.writeFileSync(STATE_FILE, JSON.stringify(s));
  } catch (_) { /* ignore */ }
}

function createWindow() {
  const state = loadState();
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  win = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1060,
    minHeight: 660,
    frame: false,
    backgroundColor: '#0b0b14',
    show: false,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  if (state.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', saveState);
  win.on('closed', () => { win = null; });
  win.on('maximize', () => send('window:maximized', true));
  win.on('unmaximize', () => send('window:maximized', false));

  // Open external links in the user's browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  if (DEV) win.webContents.openDevTools({ mode: 'detach' });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    createWindow();
    buildMenu();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
}

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Export current view as CSV', accelerator: 'CmdOrCtrl+E', click: () => send('menu:export', 'csv') },
        { label: 'Export workspace as JSON', click: () => send('menu:export', 'json') },
        { label: 'Print / Save as PDF', accelerator: 'CmdOrCtrl+P', click: () => send('menu:print') },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'Alt+F4', role: 'quit' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Command palette', accelerator: 'CmdOrCtrl+K', click: () => send('menu:palette') },
        { label: 'Toggle units', accelerator: 'CmdOrCtrl+U', click: () => send('menu:units') },
        { label: 'Toggle theme', accelerator: 'CmdOrCtrl+Shift+L', click: () => send('menu:theme') },
        { type: 'separator' },
        { label: 'Reload', accelerator: 'CmdOrCtrl+R', role: 'reload' },
        { label: 'Toggle developer tools', accelerator: 'F12', role: 'toggleDevTools' },
        { label: 'Zoom in', role: 'zoomIn' },
        { label: 'Zoom out', role: 'zoomOut' },
        { label: 'Reset zoom', role: 'resetZoom' },
      ],
    },
    {
      label: 'Tools',
      submenu: ['dashboard', 'compare', 'garage', 'cost', 'towing', 'library', 'insights', 'saved', 'settings']
        .map((id, i) => ({ label: id[0].toUpperCase() + id.slice(1), accelerator: 'CmdOrCtrl+Alt+' + (i + 1), click: () => send('menu:navigate', id) })),
    },
    {
      label: 'Help',
      submenu: [
        { label: 'About Carfitin', click: () => send('menu:navigate', 'settings') },
        { type: 'separator' },
        { label: 'Star Carfitin on GitHub', click: () => shell.openExternal('https://github.com/mrbusy1/carfitin') },
        { label: 'Report an issue', click: () => shell.openExternal('https://github.com/mrbusy1/carfitin/issues') },
        { type: 'separator' },
        { label: 'Open data source (carruler.com)', click: () => shell.openExternal('https://carruler.com/') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ---------- IPC ---------- */
ipcMain.handle('app:info', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
  isElectron: true,
}));

ipcMain.on('window:action', (_e, action) => {
  if (!win || win.isDestroyed()) return;
  if (action === 'minimize') win.minimize();
  else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (action === 'close') win.close();
});

ipcMain.handle('window:ismaximized', () => (win ? win.isMaximized() : false));

ipcMain.handle('file:save', async (_e, opts) => {
  if (!win) return { ok: false, error: 'No window' };
  const result = await dialog.showSaveDialog(win, {
    title: opts.title || 'Export',
    defaultPath: opts.filename || 'carfitin-export.csv',
    filters: opts.filters || [
      { name: 'CSV', extensions: ['csv'] },
      { name: 'JSON', extensions: ['json'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    fs.writeFileSync(result.filePath, opts.content, opts.encoding === 'base64' ? 'base64' : 'utf8');
    return { ok: true, path: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('file:openDialog', async (_e, opts) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: opts && opts.filters });
  if (r.canceled || !r.filePaths.length) return null;
  return { path: r.filePaths[0], content: fs.readFileSync(r.filePaths[0], 'utf8') };
});

ipcMain.on('app:print', () => { if (win) win.webContents.print({ silent: false }); });
ipcMain.on('shell:external', (_e, url) => { if (/^https?:/.test(url)) shell.openExternal(url); });

ipcMain.handle('clipboard:write', (_e, text) => {
  require('electron').clipboard.writeText(String(text || ''));
  return { ok: true };
});

/* ---------- GitHub repo stats for the sidebar card ----------
   The renderer is sandboxed with connect-src 'none', so the request happens
   here in the main process. Results are cached for 30 minutes and the last
   good answer is reused when the machine is offline. */
const GH_REPO = 'mrbusy1/carfitin';
const GH_URL = 'https://github.com/' + GH_REPO;
const GH_CACHE = path.join(app.getPath('userData'), 'github-repo-cache.json');
const GH_TTL = 30 * 60 * 1000;

function readGhCache() {
  try { return JSON.parse(fs.readFileSync(GH_CACHE, 'utf8')); } catch (_) { return null; }
}

ipcMain.handle('gh:repo', async () => {
  const cached = readGhCache();
  const base = { repo: GH_REPO, url: GH_URL, stars: 0, forks: 0, description: '', checked: null, stale: true };
  if (cached && Date.now() - (cached.checked || 0) < GH_TTL) {
    return { ...base, ...cached, stale: false };
  }
  try {
    const https = require('https');
    const data = await new Promise((resolve, reject) => {
      const req = https.get('https://api.github.com/repos/' + GH_REPO, {
        headers: { 'User-Agent': 'Carfitin-Desktop', Accept: 'application/vnd.github+json' },
        timeout: 6000,
      }, (res) => {
        if (res.statusCode !== 200) { res.resume(); reject(new Error('HTTP ' + res.statusCode)); return; }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; });
        res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
    });
    const fresh = {
      stars: data.stargazers_count || 0,
      forks: data.forks_count || 0,
      description: data.description || '',
      checked: Date.now(),
    };
    try { fs.writeFileSync(GH_CACHE, JSON.stringify(fresh)); } catch (_) { /* read-only profile */ }
    return { ...base, ...fresh, stale: false };
  } catch (err) {
    return { ...base, ...(cached || {}), error: err.message };
  }
});
