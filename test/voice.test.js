// Voice cloning tests: text prep, voice library + reference clean-up (real FFmpeg),
// the Hugging Face provider against a fake Chatterbox Space, the offline engine
// (real Python server in mock mode, when Python + FastAPI are available), and
// voice-over tracks in the timeline render.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as E from '../engine/index.js';

const require = createRequire(import.meta.url);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mabrig-voice-'));
const P = (n) => path.join(dir, n);
let server, base, calls = [], vcCalls = [], uploads = 0, failAfter = Infinity;

// speech-like test audio: 0.25 s voiced syllables with short and long pauses
const speech = (file, seconds) => E.runFFmpeg(['-f', 'lavfi', '-i',
  `aevalsrc='if(lt(mod(t,0.55),0.3)*lt(mod(t,4),3.4),(0.5*sin(2*PI*140*t)+0.2*sin(2*PI*280*t))*sin(PI*mod(t,0.55)/0.3),0)+0.002*(random(0)-0.5)':s=44100:d=${seconds}`,
  '-c:a', 'pcm_s16le', file]);

before(async () => {
  E.configure({
    ffmpeg: process.env.MABRIG_FFMPEG || require('ffmpeg-static'),
    ffprobe: process.env.MABRIG_FFPROBE || require('ffprobe-static').path,
    dataDir: path.join(dir, 'data'),
  });
  await speech(P('me.wav'), 16);
  await speech(P('short.wav'), 4);
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'sine=f=330:d=1.6:sample_rate=24000', '-c:a', 'pcm_s16le', P('chunk.wav')]);

  // Fake Chatterbox Space (Gradio REST API)
  server = http.createServer((req, res) => {
    if (req.url === '/gradio_api/upload') { uploads++; req.resume(); req.on('end', () => res.end(JSON.stringify(['/tmp/gradio/ref.wav']))); return; }
    if (req.method === 'POST' && req.url === '/gradio_api/call/convert') {
      let b = ''; req.on('data', (d) => (b += d));
      req.on('end', () => { vcCalls.push(JSON.parse(b).data); res.end(JSON.stringify({ event_id: 'v' + vcCalls.length })); });
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/gradio_api/call/convert/')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      setTimeout(() => res.end(`event: complete\ndata: ${JSON.stringify([{ path: '/tmp/vc.wav', url: `${base}/file/chunk.wav` }])}\n\n`), 10);
      return;
    }
    if (req.method === 'POST' && req.url === '/gradio_api/call/generate_tts_audio') {
      let b = ''; req.on('data', (d) => (b += d));
      req.on('end', () => { calls.push(JSON.parse(b).data); res.end(JSON.stringify({ event_id: 'e' + calls.length })); });
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/gradio_api/call/generate_tts_audio/')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (calls.length > failAfter) { res.end('event: error\ndata: "You have exceeded your GPU quota (30s requested vs. 4s left)."\n\n'); return; }
      res.write('event: heartbeat\ndata: null\n\n');
      setTimeout(() => res.end(`event: complete\ndata: ${JSON.stringify([{ path: '/tmp/out.wav', url: `${base}/file/chunk.wav` }])}\n\n`), 20);
      return;
    }
    if (req.url.startsWith('/file/')) { fs.createReadStream(P('chunk.wav')).pipe(res); return; }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  E.voice.VOICE_SPACES.en.id = base;
  E.voice.VOICE_SPACES.multi.id = base;
  E.voice.VOICE_SPACES.vc.id = base;
  await speech(P('sermon.wav'), 47);
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=12', '-i', P('me.wav'), '-t', '12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', P('clip.mp4')]);
});
after(() => { server?.close(); E.voice.local.stop(); });

test('text: scripture references, markdown, URLs and chunking', () => {
  const t = E.voice.cleanText('# Title\n\nRead **1 Cor 13:4-7** (KJV) & Jn 3:16 at https://store.mabrigkorie.org/books. Sunday 10:30.');
  assert.match(t, /^Title\n\nRead First Corinthians chapter 13, verses 4 to 7, K J V and John chapter 3, verse 16 at store dot mabrigkorie dot org\. Sunday 10:30\.$/);
  const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i + 1} is here.`).join(' ') + '\n\nNew paragraph.';
  const chunks = E.voice.splitChunks(long, 120);
  assert.ok(chunks.length > 4);
  assert.ok(chunks.every((c) => c.text.length <= 120));
  assert.equal(chunks.at(-1).text, 'New paragraph.');
  assert.equal(chunks.at(-2).para_end, true);
  assert.equal(chunks.map((c) => c.text).join(' ').split('Sentence number').length - 1, 30);
  assert.ok(E.voice.splitChunks('word '.repeat(200), 100).every((c) => c.text.length <= 100));
});

test('voice library: consent, quality grading, short clips, duplicates', async () => {
  await assert.rejects(E.voice.createVoice({ name: 'X', source: P('me.wav'), consent: false }), /permission/);
  await assert.rejects(E.voice.createVoice({ name: 'Short', source: P('short.wav'), consent: true }), /at least 6 seconds/);
  const v = await E.voice.createVoice({ name: 'Mabrig - Teaching', source: P('me.wav'), consent: true });
  assert.ok(v.quality.seconds >= 6 && v.quality.seconds <= 20, `seconds ${v.quality.seconds}`);
  assert.ok(v.quality.score > 0);
  const ref = await E.probe(v.reference);
  assert.equal(ref.hasAudio, true);
  await assert.rejects(E.voice.createVoice({ name: 'mabrig - teaching', source: P('me.wav'), consent: true }), /already have/);
  assert.equal(E.voice.listVoices().length, 1);
  assert.equal(E.voice.renameVoice(v.id, 'Mabrig - Narration').name, 'Mabrig - Narration');
  assert.equal(fs.readdirSync(path.join(dir, 'data', 'voices')).length, 1); // failed attempts left nothing behind
});

test('Hugging Face provider: uploads the voice once, sends every chunk, joins WAV + MP3', async () => {
  const [v] = E.voice.listVoices();
  calls = []; uploads = 0;
  const text = 'Beloved, turn to Rom 12:11. ' + 'Stay on fire and never stop burning. '.repeat(14) + '\n\nAmen.';
  let last = 0;
  const r = await E.voice.speak({ provider: 'hf', voiceId: v.id, text, model: 'standard', exaggeration: 0.85, cfg: 0.3, seed: 7, title: 'Fire' },
    { outDir: P('out'), onProgress: (p) => (last = p) });
  assert.equal(uploads, 1);
  assert.equal(calls.length, r.chunks);
  assert.ok(r.chunks >= 3);
  assert.match(calls[0][0], /Romans chapter 12, verse 11/);
  assert.deepEqual(calls[0].slice(1), [{ path: '/tmp/gradio/ref.wav', orig_name: 'reference.wav', meta: { _type: 'gradio.FileData' } }, 0.85, 0.8, 8, 0.3, false]);
  assert.ok(calls.every((c) => c[0].length <= 280));
  assert.equal(r.partial, false);
  assert.equal(last, 1);
  assert.ok(fs.existsSync(r.path) && fs.existsSync(r.mp3));
  assert.ok(r.seconds > r.chunks * 1.6, `joined length ${r.seconds}`); // chunks + pauses
});

test('Hugging Face provider: multilingual sends the language; quota mid-way keeps the finished parts', async () => {
  const [v] = E.voice.listVoices();
  calls = []; failAfter = 2;
  const r = await E.voice.speak({ provider: 'hf', voiceId: v.id, model: 'multilingual', language: 'fr',
    text: 'Bonjour mes amis. '.repeat(40) }, { outDir: P('out') });
  failAfter = Infinity;
  assert.equal(calls[0][1], 'fr');
  assert.equal(r.done, 2);
  assert.equal(r.partial, true);
  assert.match(r.warning, /free Hugging Face GPU time/);
  assert.ok(fs.existsSync(r.path));
});

const pyOk = spawnSync(process.env.MABRIG_TEST_PYTHON || 'python3', ['-c', 'import fastapi, uvicorn, soundfile, numpy, librosa'], { windowsHide: true }).status === 0;
test('offline engine: starts the Python server and speaks (mock model)', { skip: !pyOk && 'Python with fastapi/soundfile not available' }, async () => {
  process.env.MABRIG_VOICE_PYTHON = process.env.MABRIG_TEST_PYTHON || 'python3';
  process.env.MVS_ENGINE = 'mock';
  const [v] = E.voice.listVoices();
  const r = await E.voice.speak({ provider: 'local', voiceId: v.id, model: 'turbo', text: 'Stay on fire. Never stop burning. Amen.' }, { outDir: P('out') });
  assert.equal(r.provider, 'local');
  assert.ok(r.seconds > 1);
  const st = E.voice.local.status();
  assert.equal(st.running, true);
  const h = await E.voice.local.health();
  assert.equal(h.service, 'mabrig-voice-engine');
  const bad = await fetch(`${st.url}/tts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(bad.status, 401); // other programs / web pages can't use it without the token
  E.voice.local.stop();
});

test('render: a voice-over track is mixed in and ducks the music', async () => {
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'mandelbrot=s=640x360', '-frames:v', '1', P('slide.png')]);
  await E.runFFmpeg(['-f', 'lavfi', '-i', 'sine=f=220:d=10', '-c:a', 'libmp3lame', P('bed.mp3')]);
  const [slide, bed] = await Promise.all([E.probe(P('slide.png')), E.probe(P('bed.mp3'))]);
  const vo = await E.probe(fs.readdirSync(P('out')).filter((f) => f.endsWith('.wav')).map((f) => P(`out/${f}`))[0]);
  const project = {
    aspect: '16:9', fps: 30, clips: [{ path: slide.path, in: 0, out: 4, info: slide, kenburns: true }],
    texts: [], subtitles: { cues: [] },
    music: [{ path: bed.path, info: bed, start: 0, volume: 0.4, duck: true },
      { path: vo.path, info: vo, start: 0.5, in: 0, out: vo.duration, volume: 1, voice: true, duck: false }],
  };
  const out = P('voiceover.mp4');
  await E.renderProject(project, out);
  const info = await E.probe(out);
  assert.equal(info.hasAudio, true);
  assert.ok(Math.abs(info.duration - 4) < 0.3);
});

test('phone app uses the same text rules as the desktop app', () => {
  const a = fs.readFileSync(new URL('../engine/voice_text.js', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../website/voice/voice_text.js', import.meta.url), 'utf8');
  assert.equal(b, a, 'website/voice/voice_text.js is out of date: copy engine/voice_text.js over it');
});

test('convert: long recordings are cut at pauses into 8-20 s parts', async () => {
  const d = (await E.probe(P('sermon.wav'))).duration;
  const cuts = await E.voice.findCuts(P('sermon.wav'), d);
  const bounds = [0, ...cuts, d];
  assert.ok(cuts.length >= 2, `cuts ${cuts}`);
  for (let i = 1; i < bounds.length; i++) {
    const len = bounds[i] - bounds[i - 1];
    assert.ok(len <= 20.01 && (len >= 8 || i === bounds.length - 1), `part ${i} is ${len.toFixed(2)} s`);
  }
  // cuts land in the pauses (the test speech pauses between 3.4 s and 4.0 s of every 4 s)
  assert.ok(cuts.every((c) => (c % 4) > 3.3 || (c % 4) < 0.1), `cuts ${cuts}`);
});

test('convert (cloud): every part goes to the voice-convert Space with the voice sample; video gets a copy', async () => {
  const [v] = E.voice.listVoices();
  vcCalls = []; uploads = 0;
  const r = await E.voice.convertRecording({ provider: 'hf', voiceId: v.id, source: P('sermon.wav'), title: 'Sunday clip' }, { outDir: P('out') });
  assert.equal(vcCalls.length, r.parts);
  assert.ok(r.parts >= 3);
  assert.equal(uploads, r.parts + 1); // voice sample once + each part
  assert.deepEqual(vcCalls[0][1], vcCalls[1][1]); // same reference every time
  assert.equal(r.partial, false);
  assert.ok(fs.existsSync(r.path) && fs.existsSync(r.mp3));
  assert.match(path.basename(r.path), /^Sunday clip \(/);

  const rv = await E.voice.convertRecording({ provider: 'hf', voiceId: v.id, source: P('clip.mp4'), replaceVideo: true }, { outDir: P('out') });
  const out = await E.probe(rv.video);
  assert.equal(out.type, 'video');
  assert.equal(out.hasAudio, true);
  assert.ok(Math.abs(out.duration - 12) < 1);
  await assert.rejects(E.voice.convertRecording({ provider: 'hf', voiceId: v.id, source: P('slide.png') }, { outDir: P('out') }), /no audio/);
});

test('convert (this PC): the local engine re-voices each part', { skip: !pyOk && 'Python with fastapi/soundfile not available' }, async () => {
  process.env.MABRIG_VOICE_PYTHON = process.env.MABRIG_TEST_PYTHON || 'python3';
  process.env.MVS_ENGINE = 'mock';
  const [v] = E.voice.listVoices();
  const r = await E.voice.convertRecording({ provider: 'local', voiceId: v.id, source: P('sermon.wav') }, { outDir: P('out') });
  assert.equal(r.provider, 'local');
  assert.equal(r.done, r.parts);
  assert.ok(Math.abs(r.seconds - 47) < 1.5, `length ${r.seconds}`); // conversion keeps the timing
  E.voice.local.stop();
});
