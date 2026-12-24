'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const OK = new Set(['state', 'generate', 'verify', 'historyList', 'historyRemove', 'shareText', 'historyExport', 'cloudSave', 'cloudClear', 'cloudSync',
  'cloudTest', 'cloudReset', 'keyBackup', 'keyRestore', 'termux', 'copy', 'saveText', 'info']);
contextBridge.exposeInMainWorld('api', {
  call: (name, arg) => (OK.has(name) ? ipcRenderer.invoke('api:' + name, arg) : Promise.reject(new Error('refusé'))),
});
