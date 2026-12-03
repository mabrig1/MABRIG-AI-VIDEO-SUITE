// Lossless Cut: trim / split / merge without re-encoding (instant, no quality loss).
// Our own implementation using FFmpeg stream copy.
import fs from 'node:fs';
import path from 'node:path';
import { runFFmpeg, probe, tmpFile } from './ffmpeg.js';

/** Export one or more segments losslessly. mode 'separate' -> one file per segment, 'merge' -> one file. */
/**
 * Lossless cuts start on the nearest keyframe at or before the mark (like every
 * lossless cutter). Pass accurate:true to re-encode at near-lossless quality and
 * cut on the exact frame instead.
 */
export async function losslessExport(file, segments, { outDir, mode = 'separate', baseName, accurate = false, onProgress, signal } = {}) {
  if (!segments?.length) throw new Error('Mark at least one segment to cut.');
  const ext = path.extname(file) || '.mp4';
  const name = baseName || path.basename(file, ext);
  outDir ||= path.dirname(file);
  const total = segments.reduce((a, s) => a + (s.end - s.start), 0);
  const parts = [];
  let done = 0;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const out = mode === 'merge' ? tmpFile(ext) : path.join(outDir, `${name}-cut${String(i + 1).padStart(2, '0')}${ext}`);
    const codec = accurate
      ? ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', '-b:a', '256k']
      : ['-c', 'copy', '-avoid_negative_ts', 'make_zero'];
    await runFFmpeg(['-ss', String(s.start), '-i', file, '-t', String(s.end - s.start), '-map', '0:v?', '-map', '0:a?',
      ...codec, '-map_metadata', '0', out], {
      duration: s.end - s.start, signal,
      onProgress: (p) => onProgress?.((done + p * (s.end - s.start)) / total),
    });
    done += s.end - s.start;
    parts.push(out);
  }
  if (mode !== 'merge') return parts;
  const list = tmpFile('.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const out = path.join(outDir, `${name}-edited${ext}`);
  await runFFmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], { duration: total, signal });
  for (const p of [...parts, list]) fs.rmSync(p, { force: true });
  return [out];
}

/** Losslessly merge several files that share the same codecs. */
export async function losslessMerge(files, out, opts = {}) {
  const list = tmpFile('.txt');
  fs.writeFileSync(list, files.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  await runFFmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], opts);
  fs.rmSync(list, { force: true });
  return out;
}

/** Extract audio only (stream copy when possible, else MP3). */
export async function extractAudio(file, out, opts = {}) {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('No audio track in this file.');
  const mp3 = out.toLowerCase().endsWith('.mp3');
  await runFFmpeg(['-i', file, '-vn', ...(mp3 ? ['-c:a', 'libmp3lame', '-q:a', '2'] : ['-c:a', 'aac', '-b:a', '192k']), out], { duration: info.duration, ...opts });
  return out;
}

/** Compress a file for sharing (re-encode at target size-friendly settings). */
export async function compress(file, out, { height = 720, crf = 28, onProgress, signal } = {}) {
  const info = await probe(file);
  await runFFmpeg(['-i', file, '-vf', `scale=-2:'min(${height},ih)'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf),
    '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], { duration: info.duration, onProgress, signal });
  return out;
}
