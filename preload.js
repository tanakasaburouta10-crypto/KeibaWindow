'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const variant = process.argv.includes('--keiba-variant=nar') ? 'nar' : 'jra';

contextBridge.exposeInMainWorld('keiba', {
  variant,
  fetchRaces: (ymd, org) => ipcRenderer.invoke('races:fetch', ymd, org),
  fetchResult: (raceId, org) => ipcRenderer.invoke('result:fetch', raceId, org),
  soundSave: (slot, name, bytes) => ipcRenderer.invoke('sound:save', slot, name, bytes),
  soundLoad: (slot) => ipcRenderer.invoke('sound:load', slot),
  soundClear: (slot) => ipcRenderer.invoke('sound:clear', slot),
  openExternal: (url) => ipcRenderer.invoke('open:external', url),
  credStatus: (site) => ipcRenderer.invoke('cred:status', site),
  credSave: (site, v) => ipcRenderer.invoke('cred:save', site, v),
  credClear: (site) => ipcRenderer.invoke('cred:clear', site),
  credFill: (site, webContentsId) => ipcRenderer.invoke('cred:fill', site, webContentsId),
  updateState: () => ipcRenderer.invoke('update:state'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, st) => cb(st)),
  version: () => ipcRenderer.invoke('app:version'),
});
