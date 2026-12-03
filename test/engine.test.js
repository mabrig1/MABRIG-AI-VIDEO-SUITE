// End-to-end engine tests on generated media. Run: npm test
// Uses MABRIG_FFMPEG / MABRIG_FFPROBE if set, else ffmpeg-static / ffprobe-static.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-test-'));
const P = (n) => path.join(dir, n);
const ff = (args) => E.runFFmpeg(args);

before(async () => {
  E.configure({
    ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'),
    ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path,
    dataDir: process.env.MABRIG_DATA || path.join(dir, 'data'),
  });
  // talking clip: 1.2 s tone, 0.8 s silence, repeated (simulates speech with pauses)
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,2),1.2),0.4*sin(440*2*PI*t),0)':s=48000:d=6",
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-c:a', 'aac', '-shortest', P('talk.mp4')]);
  await ff(['-f', 'lavfi', '-i', 'smptebars=s=720x1280:r=30:d=3', '-c:v', 'libx264', '-preset', 'ultrafast', P('vertical.mp4')]);
  await ff(['-f', 'lavfi', '-i', 'mandelbrot=s=800x600', '-frames:v', '1', P('photo.png')]);
  await ff(['-f', 'lavfi', '-i', 'color=c=orange@1:s=200x80', '-frames:v', '1', P('logo.png')]);
  await ff(['-f', 'lavfi', '-i', 'sine=f=220:d=20', '-c:a', 'libmp3lame', P('music.mp3')]);
});

test('probe reads video, audio and images', async () => {
  const v = await E.probe(P('talk.mp4'));
  assert.equal(v.width, 1280); assert.ok(v.hasAudio); assert.ok(Math.abs(v.duration - 6) < 0.2);
  const img = await E.probe(P('photo.png'));
  assert.equal(img.isImage, true);
  const vert = await E.probe(P('vertical.mp4'));
  assert.equal(vert.hasAudio, false);
});

test('auto-edit finds the speech and drops the silences', async () => {
  const r = await E.detectSpeech(P('talk.mp4'), { minSilence: 0.4, margin: 0.05 });
  assert.equal(r.segments.length, 3, JSON.stringify(r.segments));
  assert.ok(r.keptDuration < 5 && r.keptDuration > 3.3, String(r.keptDuration));
});

test('full timeline render: transitions, looks, text, captions, music ducking, logo, Ken Burns, speed', async () => {
  const [talk, vert, photo, music] = await Promise.all(['talk.mp4', 'vertical.mp4', 'photo.png', 'music.mp3'].map((f) => E.probe(P(f))));
  const project = {
    aspect: '16:9', fps: 30, fit: 'blur', look: 'epic', fadeIn: 0.5, fadeOut: 0.5,
    clips: [
      { path: talk.path, in: 0, out: 4, info: talk, enhance: true, transition: { type: 'fade', duration: 0.5 } },
      { path: vert.path, in: 0, out: 3, speed: 1.5, info: vert, look: 'noir', transition: { type: 'slideleft', duration: 0.4 } },
      { path: photo.path, in: 0, out: 3, info: photo, kenburns: true },
    ],
    texts: [{ text: 'Stay on fire 🔥\nSecond line', start: 0.2, end: 3, style: 'title', position: 'center' },
      { text: 'Lower third: Pastor Name', start: 3, end: 6, style: 'lower', position: 'lower', animation: 'pop' }],
    subtitles: { burn: true, cues: [{ start: 0.1, end: 1.2, text: 'Hello church' }, { start: 2, end: 3.1, text: "God's {grace} is enough" }], style: { size: 56 } },
    music: [{ path: music.path, info: music, start: 0, volume: 0.4, duck: true, fadeOut: 1 }],
    watermark: { path: P('logo.png'), position: 'tr', opacity: 0.8 },
  };
  const out = P('render.mp4');
  let last = 0;
  const r = await E.renderProject(project, out, { onProgress: (p) => (last = p) });
  const expected = 4 + 2 + 3 - 0.5 - 0.4;
  assert.ok(Math.abs(r.duration - expected) < 0.05, `${r.duration} vs ${expected}`);
  const o = await E.probe(out);
  assert.equal(o.width, 1920); assert.equal(o.height, 1080); assert.ok(o.hasAudio);
  assert.ok(Math.abs(o.duration - expected) < 0.25, `out ${o.duration}`);
  assert.equal(last, 1);
});

test('vertical 9:16 export, WhatsApp preset, no transitions', async () => {
  const talk = await E.probe(P('talk.mp4'));
  const project = { aspect: '9:16', fps: 30, fit: 'fill', look: 'revival', clips: [
    { path: talk.path, in: 0, out: 2, info: talk }, { path: talk.path, in: 2, out: 4, info: talk, mute: true }] };
  await E.renderProject(project, P('vert.mp4'), { preset: 'whatsapp' });
  const o = await E.probe(P('vert.mp4'));
  assert.equal(o.width, 720); assert.equal(o.height, 1280);
  assert.ok(Math.abs(o.duration - 4) < 0.2);
});

test('voice enhancement (RNNoise) writes a new file and keeps video', async () => {
  assert.ok(E.rnnoiseModel(), 'bundled std.rnnn model should be found');
  await E.enhanceFile(P('talk.mp4'), P('enhanced.mp4'));
  const o = await E.probe(P('enhanced.mp4'));
  assert.ok(o.hasVideo && o.hasAudio);
});

test('lossless cut: separate and merged', async () => {
  const segs = [{ start: 0, end: 2 }, { start: 4, end: 6 }];
  const parts = await E.losslessExport(P('talk.mp4'), segs, { outDir: dir, mode: 'separate' });
  assert.equal(parts.length, 2);
  const [merged] = await E.losslessExport(P('talk.mp4'), segs, { outDir: dir, mode: 'merge' });
  const o = await E.probe(merged);
  assert.ok(o.duration > 3.8 && o.duration < 4.3, String(o.duration));
  const [exact] = await E.losslessExport(P('talk.mp4'), [{ start: 0.5, end: 1.5 }], { outDir: dir, mode: 'merge', accurate: true, baseName: 'exact' });
  assert.ok(Math.abs((await E.probe(exact)).duration - 1) < 0.1);
});

test('SRT round trip and timeline mapping', () => {
  const cues = [{ start: 1.5, end: 3.25, text: 'Line one' }, { start: 4, end: 5, text: 'Two\nlines' }];
  assert.deepEqual(E.parseSrt(E.toSrt(cues)), cues);
  const m = E.cuesToTimeline(cues, { speed: 2 }, 10);
  assert.equal(m[0].start, 10.75);
});

test('AI background removal (RVM) when the model is present', { skip: !fs.existsSync(process.env.RVM_MODEL || '/nonexistent') }, async () => {
  fs.mkdirSync(E.models.modelsDir(), { recursive: true });
  fs.copyFileSync(process.env.RVM_MODEL, E.models.rvmModelPath());
  await ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=15:d=1', '-c:v', 'libx264', '-preset', 'ultrafast', P('short.mp4')]);
  for (const type of ['green', 'blur', 'transparent']) {
    const out = P(`nobg-${type}.${type === 'transparent' ? 'webm' : 'mp4'}`);
    await E.removeBackground(P('short.mp4'), out, { background: { type } });
    const o = await E.probe(out);
    assert.ok(o.hasVideo && o.duration > 0.8, `${type} ${o.duration}`);
  }
});
