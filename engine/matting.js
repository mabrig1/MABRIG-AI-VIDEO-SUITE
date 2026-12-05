// AI background removal — runs the Robust Video Matting ONNX model locally with
// onnxruntime-node (MIT). This is our own inference code; the model file is an
// optional user download (see models.js and LICENSING.md).
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { config, probe, runFFmpeg, tmpFile } from './ffmpeg.js';
import { rvmModelPath } from './models.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Pass 1: produce a greyscale alpha-matte video (white = person). */
export async function createMatte(input, { maxSide = 1280, start = 0, end, onProgress, signal } = {}) {
  const model = rvmModelPath();
  if (!fs.existsSync(model)) throw new Error('Background-removal model not downloaded yet. Open AI Tools → Setup.');
  let ort;
  try { ort = await import('onnxruntime-node'); } catch { throw new Error('onnxruntime-node is not installed (run npm install).'); }
  const info = await probe(input);
  if (!info.hasVideo) throw new Error('This file has no video.');
  const k = Math.min(1, maxSide / Math.max(info.width, info.height));
  const w = even(info.width * k), h = even(info.height * k);
  const fps = info.fps || 30;
  const len = (end ?? info.duration) - start;
  const totalFrames = Math.max(1, Math.round(len * fps));
  const ratio = Math.min(1, 512 / Math.max(w, h));

  const session = await ort.InferenceSession.create(model, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' });
  const zero = () => new ort.Tensor('float32', new Float32Array([0]), [1, 1, 1, 1]);
  let rec = { r1i: zero(), r2i: zero(), r3i: zero(), r4i: zero() };
  const dsr = new ort.Tensor('float32', new Float32Array([ratio]), [1]);

  const cfg = config();
  const dec = spawn(cfg.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-ss', String(start), '-t', String(len), '-i', input, '-vf', `scale=${w}:${h},fps=${fps}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { windowsHide: true });
  const matte = tmpFile('.mp4');
  const enc = spawn(cfg.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', matte], { windowsHide: true });
  let encErr = '';
  enc.stderr.on('data', (d) => (encErr += d));
  const encDone = new Promise((res, rej) => enc.on('close', (c) => (c === 0 ? res() : rej(new Error('Matte encode failed: ' + encErr.slice(-800))))));
  const abort = () => { dec.kill('SIGKILL'); enc.kill('SIGKILL'); };
  signal?.addEventListener('abort', abort, { once: true });

  const frameBytes = w * h * 3;
  const plane = w * h;
  const src = new Float32Array(3 * plane);
  const grey = Buffer.alloc(plane);
  let pending = Buffer.alloc(0);
  let n = 0;
  for await (const chunk of dec.stdout) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= frameBytes) {
      const fr = pending.subarray(0, frameBytes);
      for (let i = 0, j = 0; i < plane; i++, j += 3) {
        src[i] = fr[j] / 255; src[i + plane] = fr[j + 1] / 255; src[i + 2 * plane] = fr[j + 2] / 255;
      }
      const out = await session.run({ src: new ort.Tensor('float32', src, [1, 3, h, w]), ...rec, downsample_ratio: dsr });
      rec = { r1i: out.r1o, r2i: out.r2o, r3i: out.r3o, r4i: out.r4o };
      const pha = out.pha.data;
      for (let i = 0; i < plane; i++) grey[i] = Math.max(0, Math.min(255, Math.round(pha[i] * 255)));
      if (!enc.stdin.write(grey)) await new Promise((r) => enc.stdin.once('drain', r));
      pending = pending.subarray(frameBytes);
      n++;
      if (n % 5 === 0) onProgress?.(Math.min(0.95, n / totalFrames));
    }
    if (signal?.aborted) break;
  }
  enc.stdin.end();
  await encDone.catch((e) => { if (!signal?.aborted) throw e; });
  signal?.removeEventListener('abort', abort);
  if (signal?.aborted) throw new Error('Cancelled');
  return { matte, w, h, fps, frames: n };
}

/**
 * Remove / replace the background of a video.
 * background: { type: 'green'|'color'|'blur'|'image'|'video'|'transparent', color, image, video }
 */
export async function removeBackground(input, output, { background = { type: 'green' }, onProgress, signal, maxSide, start = 0, end } = {}) {
  const info = await probe(input);
  const len = (end ?? info.duration) - start;
  // Validate replacement media before running the expensive segmentation pass.
  if (background.type === 'video' || background.type === 'image') {
    const path = background.type === 'video' ? background.video : background.image;
    if (typeof path !== 'string' || !path) throw new Error('Select a replacement background file.');
    const replacement = await probe(path);
    if (!replacement.hasVideo || (background.type === 'video' && (replacement.isImage || replacement.duration <= 0))) throw new Error('Select a valid replacement video or image.');
  }
  const m = await createMatte(input, { maxSide, start, end, signal, onProgress: (p) => onProgress?.(p * 0.85) });
  try {
    await compositeMatte(input, output, m, { background, start, len, signal, onProgress: p => onProgress?.(0.85 + p * 0.15) });
  } finally {
    fs.rm(m.matte, { force: true }, () => {});
  }
  return output;
}

/** Composite a precomputed alpha matte. Also used by model-free rendering tests. */
export async function compositeMatte(input, output, m, { background = { type: 'green' }, start = 0, len, signal, onProgress } = {}) {
  const { w, h } = m;
  const ins = ['-ss', String(start), '-t', String(len), '-i', input, '-i', m.matte];
  let bg;
  switch (background.type) {
    case 'blur': bg = `[0:v]scale=${w}:${h},boxblur=25:3[bg]`; break;
    case 'image': ins.push('-loop', '1', '-i', background.image); bg = `[2:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${m.fps},setpts=PTS-STARTPTS[bg]`; break;
    case 'video': ins.push('-stream_loop', '-1', '-i', background.video); bg = `[2:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${m.fps},setpts=PTS-STARTPTS[bg]`; break;
    case 'color': bg = `color=c=${(background.color || '#000000').replace('#', '0x')}:s=${w}x${h}:r=${m.fps}[bg]`; break;
    case 'transparent': bg = null; break;
    default: bg = `color=c=0x00FF00:s=${w}x${h}:r=${m.fps}[bg]`;
  }
  const fg = `[0:v]scale=${w}:${h},fps=${m.fps},setsar=1,setpts=PTS-STARTPTS,format=rgba[fgc];[1:v]scale=${w}:${h},setsar=1,setpts=PTS-STARTPTS,format=gray[al];[fgc][al]alphamerge[fg]`;
  const graph = bg ? `${fg};${bg};[bg][fg]overlay=shortest=1:format=auto,format=yuv420p[v]` : `${fg};[fg]format=yuva420p[v]`;
  const transparent = background.type === 'transparent';
  const args = [...ins, '-filter_complex', graph, '-map', '[v]', '-map', '0:a?',
    ...(transparent ? ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '30', '-row-mt', '1', '-c:a', 'libopus']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart']),
    '-t', String(len), output];
  await runFFmpeg(args, { duration: len, signal, onProgress });
  return output;
}
