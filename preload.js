'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('keiba', {
  fetchRaces: (ymd) => ipcRenderer.invoke('races:fetch', ymd),
  fetchResult: (raceId) => ipcRenderer.invoke('result:fetch', raceId),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  credStatus: () => ipcRenderer.invoke('cred:status'),
  credSave: (v) => ipcRenderer.invoke('cred:save', v),
  credClear: () => ipcRenderer.invoke('cred:clear'),
  credFill: (webContentsId) => ipcRenderer.invoke('cred:fill', webContentsId),
  updateState: () => ipcRenderer.invoke('update:state'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, st) => cb(st)),
  version: () => ipcRenderer.invoke('app:version'),
});
