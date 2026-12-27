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
  // 投票サイトが開く別ウィンドウを、窓の中の枠に入れて扱う（地方競馬用）
  popSlots: (rects) => ipcRenderer.send('popups:slots', rects),
  popList: () => ipcRenderer.invoke('popups:list'),
  popActivate: (slot, id) => ipcRenderer.invoke('popups:activate', slot, id),
  popMove: (id) => ipcRenderer.invoke('popups:move', id),
  popClose: (id) => ipcRenderer.invoke('popups:close', id),
  popNav: (id, what) => ipcRenderer.invoke('popups:nav', id, what),
  popZoom: (id, dir) => ipcRenderer.invoke('popups:zoom', id, dir),
  onPopups: (cb) => ipcRenderer.on('popups:state', (_e, st) => cb(st)),
});
