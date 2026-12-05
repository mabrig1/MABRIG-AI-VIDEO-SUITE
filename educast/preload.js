'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (cb) => {
  const fn = (_e, d) => cb(d);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('edu', {
  info: () => ipcRenderer.invoke('app:info'),

  listSources: () => ipcRenderer.invoke('sources:list'),
  selectSource: (o) => ipcRenderer.invoke('sources:select', o),

  startCursor: () => ipcRenderer.send('cursor:start'),
  stopCursor: () => ipcRenderer.send('cursor:stop'),
  onCursor: on('cursor'),
  onClick: on('input:click'),
  onKey: on('input:key'),

  // mini recorder window while recording
  recordingMode: () => ipcRenderer.send('win:recording'),
  normalMode: () => ipcRenderer.send('win:normal'),

  onCmd: on('cmd'),

  recBegin: (o) => ipcRenderer.invoke('rec:begin', o),
  recChunk: (buf) => ipcRenderer.invoke('rec:chunk', buf),
  recEnd: (o) => ipcRenderer.invoke('rec:end', o),
  recAbort: () => ipcRenderer.invoke('rec:abort'),
  onExportProgress: on('export:progress'),

  convertPick: () => ipcRenderer.invoke('convert:pick'),
  convertRun: (file) => ipcRenderer.invoke('convert:run', file),

  phoneStart: () => ipcRenderer.invoke('phone:start'),
  phoneAnswer: (a) => ipcRenderer.send('phone:answer', a),
  onPhoneOffer: on('phone:offer'),
  onPhoneBye: on('phone:bye'),

  chooseFolder: () => ipcRenderer.invoke('dialog:folder'),
  openPath: (p) => ipcRenderer.invoke('shell:open', p),
  reveal: (p) => ipcRenderer.invoke('shell:reveal', p)
});
