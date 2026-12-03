// Tests the Hugging Face (Gradio REST) provider against a local fake Space.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-hf-'));
let server, base, calls = [], failAfter = Infinity;

before(async () => {
  E.configure({ ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'), ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path, dataDir: dir });
  // two "Space" outputs with different size/fps, like the real 5B and 14B Spaces
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=832x480:r=24:d=5', '-pix_fmt', 'yuv420p', path.join(dir, 'a.mp4')]);
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'mandelbrot=s=832x464:r=16', '-t', '5', '-pix_fmt', 'yuv420p', path.join(dir, 'b.mp4')]);
  server = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer hf_test') { res.writeHead(401); return res.end('{"error":"unauthorized"}'); }
    if (req.url === '/gradio_api/upload') { req.resume(); req.on('end', () => res.end(JSON.stringify(['/tmp/gradio/start.png']))); return; }
    const m = req.url.match(/^\/(t2v|i2v)\/gradio_api\/call\/generate_video(?:\/(\w+))?$/) || req.url.match(/^\/gradio_api\/call\/generate_video(?:\/(\w+))?$/);
    if (req.method === 'POST' && req.url.includes('/gradio_api/call/')) {
      let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { calls.push(JSON.parse(b).data); res.end(JSON.stringify({ event_id: 'e' + calls.length })); });
      return;
    }
    if (req.method === 'GET' && req.url.includes('/gradio_api/call/')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const n = calls.length;
      if (n > failAfter) { res.end('event: error\ndata: "You have exceeded your GPU quota (60s requested vs. 12s left)."\n\n'); return; }
      const file = calls[n - 1][0] ? 'b.mp4' : 'a.mp4';
      res.write('event: heartbeat\ndata: null\n\n');
      setTimeout(() => res.end(`event: complete\ndata: ${JSON.stringify([{ video: { path: '/tmp/x.mp4', url: `${base}/file/${file}` } }, 7])}\n\n`), 50);
      return;
    }
    if (req.url.startsWith('/file/')) { fs.createReadStream(path.join(dir, path.basename(req.url))).pipe(res); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

const spaces = () => ({ t2v: base, i2v: base });

test('text-to-video 15 s: t2v then chained i2v shots, normalised and joined', async () => {
  calls = []; failAfter = Infinity;
  const r = await E.hf.generateVideoHF({ hfToken: 'hf_test', spaces: spaces(), mode: 't2v', prompt: 'sunrise', scenes: ['a', 'b', 'c'], seconds: 15, aspect: '16:9' }, { outDir: dir });
  assert.equal(calls.length, 3);
  assert.equal(calls[0][0], null, 'first shot is pure text-to-video');
  assert.equal(calls[1][0].path, '/tmp/gradio/start.png', 'next shots start from the last frame');
  assert.equal(calls[1][1], 'sunrise. b');
  const info = await E.probe(r.path);
  assert.equal(info.width, 832); assert.equal(info.height, 480);
  assert.ok(Math.abs(info.duration - 15) < 0.4, String(info.duration));
});

test('quota running out keeps the shots already made', async () => {
  calls = []; failAfter = 2;
  const msgs = [];
  const r = await E.hf.generateVideoHF({ hfToken: 'hf_test', spaces: spaces(), mode: 't2v', prompt: 'x', seconds: 20 }, { outDir: dir, onProgress: (p, m) => msgs.push(m) });
  assert.equal(r.shots, 2); assert.equal(r.requestedShots, 4);
  assert.ok(msgs.some((m) => /free Hugging Face GPU time/.test(m)));
});

test('bad token gives a clear message', async () => {
  failAfter = Infinity;
  await assert.rejects(E.hf.generateVideoHF({ hfToken: 'wrong', spaces: spaces(), mode: 't2v', prompt: 'x', seconds: 5 }, { outDir: dir }), /token/i);
});
