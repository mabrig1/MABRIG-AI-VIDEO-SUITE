// CPU-only throughput of the local AI and media steps, on generated media.
// Reports the real-time factor (processing time / media time; below 1 = faster than real time).
//
//   RVM_MODEL=/path/rvm_mobilenetv3_fp32.onnx node bench/media.bench.js   → bench/results/media.json
// The matting row is skipped when RVM_MODEL is not set.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-bench-'));
const P = (n) => path.join(dir, n);
E.configure({
  ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'),
  ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path,
  dataDir: path.join(dir, 'data'),
});

const SECONDS = Number(process.env.BENCH_SECONDS || 60);
const time = async (fn) => { const t0 = performance.now(); const r = await fn(); return [(performance.now() - t0) / 1000, r]; };

// a "talking" clip: 1080p30 video, tone bursts with pauses standing in for speech, plus noise
await E.runFFmpeg(['-f', 'lavfi', '-i', `testsrc2=s=1920x1080:r=30:d=${SECONDS}`,
  '-f', 'lavfi', '-i', `aevalsrc='if(lt(mod(t,3),2),0.35*sin(220*2*PI*t)*sin(3*PI*t),0)+0.02*(random(0)-0.5)':s=48000:d=${SECONDS}`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-g', '60', '-c:a', 'aac', '-shortest', P('talk.mp4')]);
const info = await E.probe(P('talk.mp4'));

const rows = [];
const add = (step, model, secs, media, note) => rows.push({ step, model, mediaSeconds: media, seconds: Math.round(secs * 100) / 100, rtf: Math.round((secs / media) * 1000) / 1000, note });

let [s] = await time(() => E.enhanceFile(P('talk.mp4'), P('enh.mp4'), { strength: 'studio' }));
add('Voice enhancer', 'RNNoise (arnndn) + EQ, compressor, loudnorm', s, SECONDS, 'video stream copied');

let r;
[s, r] = await time(() => E.detectSpeech(P('talk.mp4')));
add('Auto-edit (silence removal)', 'FFmpeg silencedetect', s, SECONDS, `${r.segments.length} segments kept`);

const project = {
  aspect: '16:9', fps: 30, fit: 'blur', look: 'epic', fadeIn: 0.5, fadeOut: 0.5,
  clips: [
    { path: info.path, in: 0, out: SECONDS / 2, info, enhance: true, transition: { type: 'fade', duration: 0.5 } },
    { path: info.path, in: SECONDS / 2, out: SECONDS, info, look: 'teal' },
  ],
  texts: [{ text: 'Stay on fire', start: 0.5, end: 4, style: 'title', position: 'center' }],
  subtitles: { burn: true, cues: Array.from({ length: Math.floor(SECONDS / 3) }, (_, i) => ({ start: i * 3, end: i * 3 + 2.5, text: `Caption line ${i + 1}` })), style: { size: 56 } },
};
[s, r] = await time(() => E.renderProject(project, P('render.mp4')));
add('Full render, 1080p H.264', 'FFmpeg filtergraph (look, transition, captions, enhance)', s, r.duration, 'libx264, CPU');

[s, r] = await time(() => E.renderProject(project, P('render-wa.mp4'), { preset: 'whatsapp' }));
add('Render, WhatsApp preset 720p', 'same timeline', s, r.duration, 'libx264, CPU');

if (process.env.RVM_MODEL && fs.existsSync(process.env.RVM_MODEL)) {
  fs.copyFileSync(process.env.RVM_MODEL, E.models.rvmModelPath());
  const clip = Math.min(10, SECONDS);
  for (const maxSide of [640, 1280]) {
    const [ms, m] = await time(() => E.createMatte(P('talk.mp4'), { maxSide, end: clip }));
    add(`Background matting, ${maxSide === 640 ? '360p' : '720p'}`, 'Robust Video Matting MobileNetV3, ONNX Runtime CPU', ms, clip, `${m.frames} frames, ${Math.round((m.frames / ms) * 10) / 10} fps`);
  }
}

const result = { generated: new Date().toISOString(), node: process.version, cpu: os.cpus()[0]?.model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), rows };
fs.mkdirSync(path.join(here, 'results'), { recursive: true });
fs.writeFileSync(path.join(here, 'results', 'media.json'), JSON.stringify(result, null, 2));
console.log(`${result.cpu} · ${result.cores} cores · ${result.memGB} GB`);
console.table(rows);
fs.rmSync(dir, { recursive: true, force: true });
