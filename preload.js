'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('keiba', {
  fetchRaces: (ymd, org) => ipcRenderer.invoke('races:fetch', ymd, org),
  fetchResult: (raceId, org) => ipcRenderer.invoke('result:fetch', raceId, org),
  soundSave: (slot, name, bytes) => ipcRenderer.invoke('sound:save', slot, name, bytes),
  soundLoad: (slot) => ipcRenderer.invoke('sound:load', slot),
  soundClear: (slot) => ipcRenderer.invoke('sound:clear', slot),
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
