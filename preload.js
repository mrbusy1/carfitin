/* Carfitin - safe bridge between renderer and Electron */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('CR_DESKTOP', {
  isElectron: true,
  info: () => ipcRenderer.invoke('app:info'),
  windowAction: (action) => ipcRenderer.send('window:action', action),
  isMaximized: () => ipcRenderer.invoke('window:ismaximized'),
  saveFile: (opts) => ipcRenderer.invoke('file:save', opts),
  openFile: (opts) => ipcRenderer.invoke('file:openDialog', opts),
  print: () => ipcRenderer.send('app:print'),
  openExternal: (url) => ipcRenderer.send('shell:external', url),
  repo: () => ipcRenderer.invoke('gh:repo'),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  on: (channel, cb) => {
    const allowed = ['menu:export', 'menu:print', 'menu:palette', 'menu:units', 'menu:theme', 'menu:navigate', 'window:maximized'];
    if (!allowed.includes(channel)) return () => {};
    const handler = (_e, payload) => cb(payload);
    ipcRenderer.on(channel, handler);
    return () => ipcRenderer.removeListener(channel, handler);
  },
});
