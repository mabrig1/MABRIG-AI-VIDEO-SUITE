// Auto-reframe: turn landscape footage into vertical 9:16 that follows the speaker.
//  1. trackFaces()  samples frames and finds the main face with a 1 MB ONNX face detector (MIT)
//  2. planCrop()    behaves like a calm camera operator: holds still, then glides when the speaker moves
//  3. cropFilter()  turns the plan into one FFmpeg crop filter with a time-based x expression
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { config, probe } from './ffmpeg.js';
import { faceModelPath } from './models.js';

const DW = 320, DH = 240; // detector input size

/** Non-maximum suppression on [x1,y1,x2,y2,score] boxes. */
export function nms(boxes, iou = 0.3) {
  const sorted = [...boxes].sort((a, b) => b[4] - a[4]);
  const keep = [];
  const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  for (const b of sorted) {
    if (keep.every((k) => {
      const ix = Math.max(0, Math.min(b[2], k[2]) - Math.max(b[0], k[0]));
      const iy = Math.max(0, Math.min(b[3], k[3]) - Math.max(b[1], k[1]));
      const inter = ix * iy;
      return inter / (area(b) + area(k) - inter + 1e-9) < iou;
    })) keep.push(b);
  }
  return keep;
}

/** Decode the detector output into faces (normalised 0..1 corner boxes). */
export function decodeFaces(scores, boxes, { threshold = 0.7 } = {}) {
  const n = scores.length / 2;
  const cand = [];
  for (let i = 0; i < n; i++) {
    const s = scores[i * 2 + 1];
    if (s > threshold) cand.push([boxes[i * 4], boxes[i * 4 + 1], boxes[i * 4 + 2], boxes[i * 4 + 3], s]);
  }
  return nms(cand).map(([x1, y1, x2, y2, score]) => ({ x1, y1, x2, y2, score, cx: (x1 + x2) / 2, cy: (y1 + y2) / 2, w: x2 - x1, h: y2 - y1 }));
}

/** Pick the speaker: biggest confident face, preferring one near where the speaker was. */
export function pickSpeaker(faces, prev) {
  if (!faces.length) return null;
  let best = null, bestScore = -1;
  for (const f of faces) {
    let s = f.w * f.h * f.score;
    if (prev) s *= 1 / (1 + 6 * Math.abs(f.cx - prev.cx)); // continuity
    if (s > bestScore) { bestScore = s; best = f; }
  }
  return best;
}

let cached = null;
async function session() {
  const model = faceModelPath();
  if (!fs.existsSync(model)) return null;
  if (cached?.model === model) return cached.s;
  const ort = await import('onnxruntime-node');
  const s = await ort.InferenceSession.create(model, { executionProviders: ['cpu'], logSeverityLevel: 3 });
  cached = { model, s, ort };
  return s;
}

/**
 * Find the speaker's face over a time range.
 * @returns {Promise<null|Array<{t:number,cx:number|null,cy:number|null,w:number}>>}
 *   null when the face model isn't installed. t is in source seconds.
 */
export async function trackFaces(file, { start = 0, end, fps = 3, onProgress, signal } = {}) {
  const s = await session();
  if (!s) return null;
  const { ort } = cached;
  const info = await probe(file);
  if (!info.hasVideo) throw new Error('This file has no video.');
  const len = Math.max(0.1, (end ?? info.duration) - start);
  const expected = Math.max(1, Math.ceil(len * fps));
  const dec = spawn(config().ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', String(start), '-t', String(len), '-i', file,
    '-vf', `fps=${fps},scale=${DW}:${DH}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { windowsHide: true });
  const abort = () => dec.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  const frameBytes = DW * DH * 3, plane = DW * DH;
  const input = new Float32Array(3 * plane);
  const track = [];
  let pending = Buffer.alloc(0), n = 0, prev = null;
  for await (const chunk of dec.stdout) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= frameBytes) {
      const fr = pending.subarray(0, frameBytes);
      for (let i = 0, j = 0; i < plane; i++, j += 3) {
        input[i] = (fr[j] - 127) / 128; input[i + plane] = (fr[j + 1] - 127) / 128; input[i + 2 * plane] = (fr[j + 2] - 127) / 128;
      }
      const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, DH, DW]) });
      const faces = decodeFaces(out.scores.data, out.boxes.data);
      const sp = pickSpeaker(faces, prev);
      if (sp) prev = sp;
      track.push({ t: +(start + n / fps).toFixed(3), cx: sp ? sp.cx : null, cy: sp ? sp.cy : null, w: sp ? sp.w : 0, faces: faces.length });
      pending = pending.subarray(frameBytes);
      n++;
      if (n % 4 === 0) onProgress?.(Math.min(0.99, n / expected));
    }
    if (signal?.aborted) break;
  }
  signal?.removeEventListener('abort', abort);
  if (signal?.aborted) throw new Error('Cancelled');
  onProgress?.(1);
  return track;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/**
 * Plan a smooth vertical crop window from a face track.
 * @param {Array<{t,cx}>} track   cx normalised 0..1 (null = no face)
 * @returns {{cw:number,ch:number,keys:Array<{t:number,x:number}>}|null}  null when no crop is needed
 */
export function planCrop(track, { srcW, srcH, aspect = 9 / 16, deadZone = 0.07, hold = 2, glide = 0.6, duration } = {}) {
  if (srcW / srcH <= aspect + 0.01) return null; // already vertical enough
  const cw = Math.min(srcW, Math.round((srcH * aspect) / 2) * 2), ch = Math.round(srcH / 2) * 2;
  const maxX = srcW - cw;
  const clampX = (cx) => Math.max(0, Math.min(maxX, Math.round(cx * srcW - cw / 2)));
  const pts = (track || []).filter((p) => p.cx != null);
  if (!pts.length) return { cw, ch, keys: [{ t: 0, x: Math.round(maxX / 2) }] };

  // fill gaps by holding the last seen face, then median-filter jitter (5 samples)
  const filled = [];
  let last = pts[0].cx;
  for (const p of track) { if (p.cx != null) last = p.cx; filled.push({ t: p.t, cx: last }); }
  const smooth = filled.map((p, i) => ({ t: p.t, cx: median(filled.slice(Math.max(0, i - 2), i + 3).map((q) => q.cx)) }));

  // camera operator: only move when the speaker leaves the dead zone for `hold` samples in a row
  const t0 = smooth[0].t;
  let cam = smooth[0].cx;
  const keys = [{ t: 0, x: clampX(cam) }];
  let away = 0;
  for (let i = 1; i < smooth.length; i++) {
    const p = smooth[i];
    if (Math.abs(p.cx - cam) > deadZone) away++; else away = 0;
    if (away >= hold) {
      const target = median(smooth.slice(i, i + 4).map((q) => q.cx));
      const ts = Math.max(keys[keys.length - 1].t, p.t - t0 - 0.15);
      keys.push({ t: +ts.toFixed(3), x: clampX(cam) }, { t: +(ts + glide).toFixed(3), x: clampX(target) });
      cam = target; away = 0;
    }
  }
  // drop keys that don't move the camera, cap complexity
  const out = keys.filter((k, i) => i === 0 || k.x !== keys[i - 1].x || (keys[i + 1] && keys[i + 1].x !== k.x));
  while (out.length > 80) out.splice(1, 2);
  if (duration != null) for (const k of out) k.t = Math.min(k.t, duration);
  return { cw, ch, keys: out };
}

/** Piecewise-linear FFmpeg expression for x(t). */
export function cropXExpr(keys) {
  if (!keys.length) return '0';
  let expr = String(keys[keys.length - 1].x);
  for (let i = keys.length - 2; i >= 0; i--) {
    const a = keys[i], b = keys[i + 1];
    const seg = a.x === b.x || b.t - a.t < 1e-3 ? String(a.x) : `${a.x}+(${b.x - a.x})*(t-${a.t})/${+(b.t - a.t).toFixed(3)}`;
    expr = `if(lt(t,${b.t}),${seg},${expr})`;
  }
  return expr;
}

/** The FFmpeg crop filter (without labels) for a plan. */
export function cropFilter(plan) {
  return `crop=w=${plan.cw}:h=${plan.ch}:x='${cropXExpr(plan.keys)}':y=0`;
}
