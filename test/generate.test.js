// Tests the app's generation client against the GPU worker in MOCK mode (no GPU needed).
// Skipped automatically if Python + FastAPI are not installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const py = process.platform === 'win32' ? 'python' : 'python3';
const hasPy = spawnSync(py, ['-c', 'import fastapi, uvicorn, numpy, PIL'], { stdio: 'ignore' }).status === 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-gen-'));
const PORT = 8790 + Math.floor(Math.random() * 100);
const URL = `http://127.0.0.1:${PORT}`;
let srv;

before(async () => {
  if (!hasPy) return;
  E.configure({ ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'), ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path, dataDir: dir });
  srv = spawn(py, [path.resolve('gpu-worker/server.py')], { env: { ...process.env, MABRIG_MOCK: '1', MABRIG_TOKEN: 'tok', PORT: String(PORT), MABRIG_OUT: path.join(dir, 'out') }, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) { try { await E.gen.workerHealth(URL); return; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  throw new Error('mock worker did not start');
});
after(() => srv?.kill());

test('health check identifies the worker', { skip: !hasPy }, async () => {
  const h = await E.gen.workerHealth(URL);
  assert.equal(h.state, 'ready');
  assert.equal(h.mock, true);
});

test('wrong token is rejected with a helpful message', { skip: !hasPy }, async () => {
  await assert.rejects(E.gen.generateVideo({ url: URL, token: 'nope', mode: 't2v', prompt: 'x', seconds: 5 }, { outDir: dir }), /access token/);
});

test('text-to-video: 12 s chained from 3 segments, exact length, progress reported', { skip: !hasPy }, async () => {
  const msgs = [];
  const r = await E.gen.generateVideo({ url: URL, token: 'tok', mode: 't2v', prompt: 'sunrise', scenes: ['a', 'b'], seconds: 12, steps: 4, resolution: '480p', aspect: '9:16' },
    { outDir: dir, onProgress: (p, m) => msgs.push([p, m]) });
  const info = await E.probe(r.path);
  assert.equal(info.width, 480); assert.equal(info.height, 832);
  assert.ok(Math.abs(info.duration - 12) < 0.1, String(info.duration));
  assert.equal(msgs.at(-1)[0], 1);
  assert.ok(msgs.some(([, m]) => /segment|Finished|Joining/i.test(m || '')), JSON.stringify(msgs));
});

test('image-to-video from a local file', { skip: !hasPy }, async () => {
  const img = path.join(dir, 'start.png');
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'color=c=orange:s=1200x800', '-frames:v', '1', img]);
  const r = await E.gen.generateVideo({ url: URL, token: 'tok', mode: 'i2v', prompt: 'fire', imagePath: img, seconds: 5, steps: 4, aspect: '16:9' }, { outDir: dir });
  const info = await E.probe(r.path);
  assert.equal(info.width, 832);
  assert.ok(Math.abs(info.duration - 5) < 0.1);
});

test('cancel stops the remote job', { skip: !hasPy }, async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 1500);
  await assert.rejects(E.gen.generateVideo({ url: URL, token: 'tok', mode: 't2v', prompt: 'x', seconds: 60, steps: 60 }, { outDir: dir, signal: ac.signal }), /Cancelled/);
});
