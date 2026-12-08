const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('keymaker', {
  issue: (details) => ipcRenderer.invoke('issue', details),
  thisUser: () => ipcRenderer.invoke('this-user'),
  copy: (text) => ipcRenderer.invoke('copy', text),
  backup: () => ipcRenderer.invoke('backup'),
});
