// Safe bridge between the UI and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

const progressListeners = new Set();
ipcRenderer.on('job:progress', (_e, msg) => progressListeners.forEach((fn) => fn(msg)));

contextBridge.exposeInMainWorld('mabrig', {
  call,
  pathForFile: (file) => webUtils.getPathForFile(file),
  onProgress: (fn) => { progressListeners.add(fn); return () => progressListeners.delete(fn); },
});
