// Mabrig AI Video Suite — FFmpeg process layer.
// FFmpeg is always run as a separate program (never linked), which keeps the
// app's own code independent of FFmpeg's licence. See LICENSING.md.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const cfg = {
  ffmpeg: process.env.MABRIG_FFMPEG || 'ffmpeg',
  ffprobe: process.env.MABRIG_FFPROBE || 'ffprobe',
  dataDir: path.join(os.homedir(), '.mabrig-ai-video-suite'),
  resourcesDir: fileURLToPath(new URL('../resources', import.meta.url)),
};

export function configure(opts = {}) {
  for (const [k, v] of Object.entries(opts)) if (v) cfg[k] = v;
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  return cfg;
}
export const config = () => cfg;
export const tmpFile = (ext) => {
  const dir = path.join(cfg.dataDir, 'tmp');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`);
};

/** Escape a file path for use inside an FFmpeg filtergraph option (Windows-safe). */
export function filterPath(p) {
  return "'" + p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'") + "'";
}

/**
 * Run ffmpeg. Progress (0..1) is reported when `duration` (seconds) is known.
 * Pass an AbortSignal to cancel.
 */
export function runFFmpeg(args, { duration = 0, onProgress, signal, onStderr } = {}) {
  return new Promise((resolve, reject) => {
    const full = ['-hide_banner', '-y', '-progress', 'pipe:1', '-nostats', ...args];
    const p = spawn(cfg.ffmpeg, full, { windowsHide: true });
    let err = '';
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
        if (m && duration > 0 && onProgress) onProgress(Math.min(1, Number(m[1]) / 1e6 / duration));
      }
    });
    p.stderr.on('data', (d) => {
      const s = d.toString();
      err = (err + s).slice(-8000);
      onStderr?.(s);
    });
    const abort = () => p.kill('SIGKILL');
    signal?.addEventListener('abort', abort, { once: true });
    p.on('error', (e) => reject(new Error(`Could not start FFmpeg (${cfg.ffmpeg}): ${e.message}`)));
    p.on('close', (code) => {
      signal?.removeEventListener('abort', abort);
      if (signal?.aborted) return reject(new Error('Cancelled'));
      if (code === 0) { onProgress?.(1); resolve(err); }
      else reject(new Error(`FFmpeg failed (code ${code}):\n${err.split('\n').slice(-15).join('\n')}`));
    });
  });
}

/** Run ffmpeg and return full stderr (used for analysis filters like silencedetect). */
export function analyze(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ffmpeg, ['-hide_banner', '-nostats', ...args], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => (err += d.toString()));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(err) : reject(new Error(err.slice(-2000)))));
  });
}

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|gif|tiff?)$/i;

export function probe(file) {
  return new Promise((resolve, reject) => {
    const p = spawn(cfg.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { windowsHide: true });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => reject(new Error(`Could not start ffprobe: ${e.message}`)));
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`Cannot read media: ${err.trim()}`));
      const j = JSON.parse(out);
      const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
      const a = j.streams.find((s) => s.codec_type === 'audio');
      const isImage = IMAGE_EXT.test(file);
      let fps = 30;
      if (v?.avg_frame_rate && v.avg_frame_rate !== '0/0') {
        const [n, d] = v.avg_frame_rate.split('/').map(Number);
        if (d) fps = n / d;
      }
      const rot = Number(v?.tags?.rotate || v?.side_data_list?.find((s) => s.rotation != null)?.rotation || 0);
      let width = v?.width || 0, height = v?.height || 0;
      if (Math.abs(rot) === 90 || Math.abs(rot) === 270) [width, height] = [height, width];
      resolve({
        path: file,
        name: path.basename(file),
        duration: isImage ? 5 : Number(j.format.duration || v?.duration || a?.duration || 0),
        width, height, fps: Math.round(fps * 100) / 100,
        hasVideo: !!v, hasAudio: !!a, isImage,
        type: isImage ? 'image' : v ? 'video' : a ? 'audio' : 'unknown',
        size: Number(j.format.size || 0),
      });
    });
  });
}

export async function thumbnail(file, at = 1, out = tmpFile('.jpg')) {
  const info = await probe(file);
  const t = info.isImage ? 0 : Math.min(at, Math.max(0, info.duration - 0.1));
  const args = info.isImage ? ['-i', file] : ['-ss', String(t), '-i', file];
  await runFFmpeg([...args, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', out]);
  return out;
}
