// Auto-Edit: remove silences / dead air (our own implementation of the idea
// popularised by auto-editor, built on FFmpeg's silencedetect).
import { analyze, probe } from './ffmpeg.js';

/**
 * Find the parts of a clip that contain sound.
 * @returns {Promise<Array<{start:number,end:number}>>} segments in source-file seconds
 */
export async function detectSpeech(file, { threshold = -35, minSilence = 0.45, margin = 0.12, minKeep = 0.25, in: tin = 0, out: tout } = {}) {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error('This clip has no audio, so silences cannot be detected.');
  const end = tout ?? info.duration;
  const log = await analyze(['-ss', String(tin), '-t', String(end - tin), '-i', file, '-vn', '-af', `silencedetect=noise=${threshold}dB:d=${minSilence}`, '-f', 'null', '-']);
  const silences = [];
  let cur = null;
  for (const line of log.split('\n')) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (s) cur = { start: Math.max(0, Number(s[1])) + tin };
    if (e && cur) { cur.end = Number(e[1]) + tin; silences.push(cur); cur = null; }
  }
  if (cur) silences.push({ start: cur.start, end });

  // Invert silences into kept segments, padded by a small margin so words aren't clipped.
  const keep = [];
  let pos = tin;
  for (const s of silences) {
    if (s.start > pos) keep.push({ start: pos, end: s.start });
    pos = Math.max(pos, s.end);
  }
  if (pos < end) keep.push({ start: pos, end });
  const padded = keep
    .map((k) => ({ start: Math.max(tin, k.start - margin), end: Math.min(end, k.end + margin) }))
    .filter((k) => k.end - k.start >= minKeep);
  // merge overlaps created by padding
  const merged = [];
  for (const k of padded) {
    const last = merged[merged.length - 1];
    if (last && k.start <= last.end + 0.05) last.end = Math.max(last.end, k.end);
    else merged.push({ ...k });
  }
  const r = (n) => Math.round(n * 1000) / 1000;
  return {
    segments: merged.map((k) => ({ start: r(k.start), end: r(k.end) })),
    originalDuration: r(end - tin),
    keptDuration: r(merged.reduce((a, k) => a + k.end - k.start, 0)),
  };
}
