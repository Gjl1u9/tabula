const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tabulaDesktop', {
  isDesktop: true,
  platform: process.platform,
  getArchiveDir: () => ipcRenderer.invoke('tabula:get-archive-dir'),
  openArchiveFolder: () => ipcRenderer.invoke('tabula:open-archive-folder'),
  saveAtlasFile: (atlasData) => ipcRenderer.invoke('tabula:save-atlas', atlasData),
  deleteAtlasFile: (id) => ipcRenderer.invoke('tabula:delete-atlas', id),
  onArchiveChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('tabula:archive-changed', handler);
    return () => ipcRenderer.removeListener('tabula:archive-changed', handler);
  },
});
