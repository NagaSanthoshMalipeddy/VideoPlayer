const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('nova', {
  ready: () => ipcRenderer.invoke('ready'),
  openFiles: () => ipcRenderer.invoke('open-files'),
  openFolder: () => ipcRenderer.invoke('open-folder'),
  expandPaths: (paths) => ipcRenderer.invoke('expand-paths', paths),
  probeMedia: (mediaPath) => ipcRenderer.invoke('probe-media', mediaPath),
  pickSubtitle: () => ipcRenderer.invoke('pick-subtitle'),
  readText: (p) => ipcRenderer.invoke('read-text', p),
  libraryGet: () => ipcRenderer.invoke('library-get'),
  libraryAddFolder: () => ipcRenderer.invoke('library-add-folder'),
  libraryRemoveFolder: (folder) => ipcRenderer.invoke('library-remove-folder', folder),
  libraryScan: () => ipcRenderer.invoke('library-scan'),
  thumbGet: (paths) => ipcRenderer.invoke('thumb-get', paths),
  thumbSave: (p, dataUrl) => ipcRenderer.invoke('thumb-save', { path: p, dataUrl }),
  saveSnapshot: (dataUrl, name) => ipcRenderer.invoke('save-snapshot', { dataUrl, name }),
  saveVoice: (name, wav) => ipcRenderer.invoke('save-voice', { name, wav }),
  savePlaylist: (items) => ipcRenderer.invoke('save-playlist', items),
  setTitle: (t) => ipcRenderer.invoke('set-title', t),
  fullscreen: (on) => ipcRenderer.invoke('fullscreen', on),
  showInFolder: (p) => ipcRenderer.invoke('show-in-folder', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onAdd: (cb) => ipcRenderer.on('media:add', (_e, d) => cb(d)),
  onCmd: (cb) => ipcRenderer.on('cmd', (_e, d) => cb(d))
});
