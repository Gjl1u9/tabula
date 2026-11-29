const { contextBridge, ipcRenderer, webUtils } = require('electron');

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
  // Make Atlas (desktop/make.js). Keys go to the main process and never come back to the page.
  make: {
    state: () => ipcRenderer.invoke('tabula:make-state'),
    savePrefs: (patch) => ipcRenderer.invoke('tabula:make-save-prefs', patch),
    setKey: (provider, key) => ipcRenderer.invoke('tabula:make-set-key', provider, key),
    removeKey: (provider) => ipcRenderer.invoke('tabula:make-remove-key', provider),
    chooseSource: () => ipcRenderer.invoke('tabula:make-choose-source'),
    pathForFile: (file) => (webUtils && file ? webUtils.getPathForFile(file) : ''),
    inspect: (source) => ipcRenderer.invoke('tabula:make-inspect', source),
    start: (opts) => ipcRenderer.invoke('tabula:make-start', opts),
    stop: (id) => ipcRenderer.invoke('tabula:make-stop', id),
    resume: (id, model) => ipcRenderer.invoke('tabula:make-resume', id, model),
    dismiss: (id) => ipcRenderer.invoke('tabula:make-dismiss', id),
    onJobs: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_e, jobs) => callback(jobs);
      ipcRenderer.on('tabula:make-jobs', handler);
      return () => ipcRenderer.removeListener('tabula:make-jobs', handler);
    },
  },
});
