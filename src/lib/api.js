// Thin wrapper over the preload bridge.
import { uid } from '@engine/timeline.js';

export const bridge = typeof window !== 'undefined' ? window.mabrig : null;
export const call = (ch, ...args) => {
  if (!bridge) return Promise.reject(new Error('Run inside the Mabrig desktop app.'));
  return bridge.call(ch, ...args);
};
export const mediaUrl = (p) => (p ? 'mabrig-media://local/' + encodeURIComponent(p) : '');
export const newJobId = () => 'job-' + uid();
export const baseName = (p = '') => p.split(/[\\/]/).pop();
export const dirName = (p = '') => p.replace(/[\\/][^\\/]*$/, '');
export const stripExt = (p = '') => p.replace(/\.[^.\\/]+$/, '');
