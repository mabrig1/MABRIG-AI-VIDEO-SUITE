// Voice cloning: a voice library on disk, reference clean-up, and speech generation with
// Chatterbox (Resemble AI, MIT licence) either on this PC (see voice_local.js) or on the
// free Hugging Face ZeroGPU Spaces. Long scripts are split into sentence chunks, each
// chunk is generated in the cloned voice, and FFmpeg joins them with natural pauses.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, runFFmpeg, analyze, probe, tmpFile } from './ffmpeg.js';
import { spaceHost, uploadFile, callSpace, downloadFileData } from './generate_hf.js';
import { cleanText, splitChunks } from './voice_text.js';
import * as local from './voice_local.js';

export { cleanText, splitChunks, VOICE_PRESETS, VOICE_LANGUAGES, estimateSeconds } from './voice_text.js';

export const VOICE_SPACES = {
  en: {
    id: 'ResembleAI/Chatterbox', api: 'generate_tts_audio',
    // inputs: text, reference audio, exaggeration, temperature, seed (0 = random), cfg/pace, VAD trim
    build: ({ text, ref, exaggeration, temperature, seed, cfg }) => [text, ref, exaggeration, temperature, seed, cfg, false],
  },
  // Speech-to-speech (re-voice a recording). Source: cloud/voice-convert-space in this repo.
  vc: {
    id: 'Mabrig/mabrig-voice-convert', api: 'convert',
    build: ({ source, ref }) => [source, ref],
  },
  multi: {
    id: 'ResembleAI/Chatterbox-Multilingual-TTS', api: 'generate_tts_audio',
    // inputs: text, language, reference audio, exaggeration, temperature, seed, cfg/pace
    build: ({ text, language, ref, exaggeration, temperature, seed, cfg }) => [text, language, ref, exaggeration, temperature, seed, cfg],
  },
};

const MIN_SECONDS = 5.5; // Chatterbox Turbo needs more than 5 s of speech
const MAX_SECONDS = 20;  // the model only listens to the first ~10 s; a little extra is kept

// ------------------------------------------------------------------ library
const voicesDir = () => { const d = path.join(config().dataDir, 'voices'); fs.mkdirSync(d, { recursive: true }); return d; };
const voiceDir = (id) => {
  if (!/^[a-f0-9]{12}$/.test(id || '')) throw new Error('Invalid voice id');
  return path.join(voicesDir(), id);
};
const readMeta = (id) => JSON.parse(fs.readFileSync(path.join(voiceDir(id), 'meta.json'), 'utf8'));
const writeMeta = (v) => { fs.writeFileSync(path.join(voiceDir(v.id), 'meta.json'), JSON.stringify(v, null, 2)); return v; };
const withPath = (v) => ({ ...v, reference: path.join(voiceDir(v.id), v.file) });

export function listVoices() {
  const out = [];
  for (const id of fs.readdirSync(voicesDir())) {
    try { out.push(withPath(readMeta(id))); } catch { /* ignore broken folders */ }
  }
  return out.sort((a, b) => b.created - a.created);
}

export const getVoice = (id) => withPath(readMeta(id));

/**
 * Create a voice from an audio/video file of the speaker.
 * consent must be true: the person confirms it is their own voice or they have the speaker's permission.
 */
export async function createVoice({ name, source, consent, owner = 'self' }) {
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new Error('Give the voice a name, e.g. "Mabrig – Teaching".');
  if (!consent) throw new Error('Please confirm this is your own voice, or that you have the speaker\'s permission.');
  if (listVoices().some((v) => v.name.toLowerCase() === name.toLowerCase())) throw new Error(`You already have a voice called "${name}".`);
  const id = crypto.randomBytes(6).toString('hex');
  const dir = voiceDir(id);
  fs.mkdirSync(dir, { recursive: true });
  try {
    const quality = await prepareReference(source, path.join(dir, 'reference.wav'));
    return withPath(writeMeta({
      id, name, created: Date.now(), file: 'reference.wav', quality,
      consent: { confirmed: true, owner: owner === 'self' ? 'self' : 'permission', at: Date.now(),
        statement: 'I confirm this is my own voice, or I have the speaker\'s permission to clone it.' },
    }));
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

/** Replace a voice's sample with a better recording. */
export async function replaceSample(id, source) {
  const v = readMeta(id);
  const tmp = path.join(voiceDir(id), 'reference.new.wav');
  const quality = await prepareReference(source, tmp);
  fs.renameSync(tmp, path.join(voiceDir(id), 'reference.wav'));
  return withPath(writeMeta({ ...v, quality, updated: Date.now() }));
}

export function renameVoice(id, name) {
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new Error('Name cannot be empty');
  return withPath(writeMeta({ ...readMeta(id), name }));
}

export function deleteVoice(id) {
  fs.rmSync(voiceDir(id), { recursive: true, force: true });
  return true;
}

// ---------------------------------------------------------- reference prep
const num = (s, re) => { const m = s.match(re); return m ? Number(m[1]) : null; };

/** Clean a recording into a reference clip (mono 24 kHz, trimmed pauses, levelled) and grade it. */
export async function prepareReference(src, dst) {
  if (!fs.existsSync(src)) throw new Error('Audio file not found.');
  const info = await probe(src).catch(() => null);
  if (!info?.hasAudio) throw new Error('That file has no audio track.');
  const vol = await analyze(['-i', src, '-vn', '-af', 'aformat=channel_layouts=mono,volumedetect', '-f', 'null', '-']);
  const maxDb = num(vol, /max_volume:\s*(-?[\d.]+) dB/) ?? -1;
  const stats = await analyze(['-i', src, '-vn', '-af', 'aformat=channel_layouts=mono,astats=length=0.03:metadata=0', '-f', 'null', '-']);
  const overall = stats.slice(stats.lastIndexOf('Overall'));
  const peak = num(overall, /RMS peak dB:\s*(-?[\d.]+)/);
  const trough = num(overall, /RMS trough dB:\s*(-?[\d.]+)/);
  const snr = peak != null && trough != null ? peak - trough : 60;
  const gain = Math.min(30, Math.max(-10, -1 - maxDb)); // peak-normalise to about -1 dBFS before trimming

  await runFFmpeg(['-i', src, '-vn', '-af', [
    'aformat=channel_layouts=mono', 'highpass=f=70', `volume=${gain.toFixed(1)}dB`,
    'silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.1:stop_periods=-1:stop_duration=0.45:stop_threshold=-42dB:stop_silence=0.3',
    'alimiter=limit=0.95',
  ].join(','), '-ar', '24000', '-t', String(MAX_SECONDS), '-c:a', 'pcm_s16le', dst]);
  const seconds = (await probe(dst)).duration;

  const warnings = [];
  let score = 100;
  if (seconds < MIN_SECONDS) {
    fs.rmSync(dst, { force: true });
    throw new Error(`Only ${seconds.toFixed(1)} s of speech found. Record at least 6 seconds of talking (10–20 s is best).`);
  }
  if (seconds < 9) { warnings.push('A little short — 10–20 seconds of speech gives the most faithful clone.'); score -= 10; }
  if (maxDb < -26) { warnings.push('The recording was very quiet. Move closer to the mic (about a hand-span away).'); score -= 20; }
  if (maxDb > -0.2) { warnings.push('Some of the audio may be distorted (too loud). Move back a little or lower the mic gain.'); score -= 20; }
  if (snr < 30) { warnings.push('Background noise detected (fan, generator, traffic or echo). A quieter room will sound cleaner.'); score -= 15; }
  return { seconds: +seconds.toFixed(1), snr: +snr.toFixed(1), peakDb: maxDb, score: Math.max(0, score), warnings };
}

// ----------------------------------------------------------------- speech
const sanitize = (s) => String(s || '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 50);

/**
 * Speak text in a cloned voice.
 * req: { provider:'local'|'hf', voiceId, text, model:'standard'|'turbo'|'multilingual', language,
 *        exaggeration, cfg, temperature, pause (ms), scripture, seed, title, hfToken }
 * Returns { path (wav), mp3, seconds, chunks, done, partial, warning }
 */
export async function speak(req, { outDir, onProgress, signal } = {}) {
  const v = getVoice(req.voiceId);
  const provider = req.provider === 'local' ? 'local' : 'hf';
  const model = req.model || 'standard';
  const language = model === 'multilingual' ? (req.language || 'en') : 'en';
  const settings = {
    exaggeration: clamp(req.exaggeration ?? 0.5, 0.25, 2), cfg: clamp(req.cfg ?? 0.5, 0, 1),
    temperature: clamp(req.temperature ?? 0.8, 0.05, 2), language,
  };
  const text = cleanText(req.text, { scripture: req.scripture !== false });
  const chunks = splitChunks(text, provider === 'hf' ? 280 : model === 'multilingual' ? 200 : 260);
  if (!chunks.length) throw new Error('Type or paste the script you want spoken.');
  if (chunks.length > 400) throw new Error('That script is very long. Split it into parts of about 15 minutes each.');

  const say = provider === 'local'
    ? await localSpeaker(v, model, settings, onProgress)
    : await hfSpeaker(v, model, settings, req.hfToken, onProgress, signal);

  const parts = [];
  let warning = null;
  for (let i = 0; i < chunks.length; i++) {
    if (signal?.aborted) throw new Error('Cancelled');
    onProgress?.(i / chunks.length * 0.94, `Part ${i + 1} of ${chunks.length}: “${chunks[i].text.slice(0, 60)}…”`);
    const seed = req.seed == null || req.seed < 0 ? null : Number(req.seed) + i;
    try {
      parts.push({ file: await say(chunks[i].text, seed, signal, i, chunks.length), paraEnd: chunks[i].para_end });
    } catch (e) {
      if (signal?.aborted || e.message === 'Cancelled') throw new Error('Cancelled');
      if (!parts.length) throw e;
      warning = `Stopped after part ${parts.length} of ${chunks.length}: ${e.message}`;
      break;
    }
  }

  onProgress?.(0.95, 'Joining the parts');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const base = path.join(outDir, `${sanitize(req.title) || sanitize(v.name) || 'Voice-over'} ${stamp}`);
  const pause = clamp(req.pause ?? 250, 0, 3000) / 1000;
  const ins = parts.flatMap((p) => ['-i', p.file]);
  const chains = parts.map((p, i) => {
    const pad = i === parts.length - 1 ? 0 : pause * (p.paraEnd ? 2.4 : 1);
    return `[${i}:a]aformat=sample_rates=24000:channel_layouts=mono${pad ? `,apad=pad_dur=${pad.toFixed(3)}` : ''}[a${i}]`;
  });
  const graph = `${chains.join(';')};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[out]`;
  await runFFmpeg([...ins, '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', `${base}.wav`]);
  await runFFmpeg(['-i', `${base}.wav`, '-c:a', 'libmp3lame', '-b:a', '192k', `${base}.mp3`]).catch(() => null);
  for (const p of parts) fs.rm(p.file, { force: true }, () => {});
  const seconds = (await probe(`${base}.wav`)).duration;
  onProgress?.(1, 'Done');
  return {
    path: `${base}.wav`, mp3: fs.existsSync(`${base}.mp3`) ? `${base}.mp3` : null, seconds,
    chunks: chunks.length, done: parts.length, partial: parts.length < chunks.length, warning, provider, voice: v.name,
  };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, Number(x)));

// ------------------------------------------------- convert a recording
const SEG_MIN = 8, SEG_MAX = 20; // seconds per part sent to the model

/** Cut points (seconds) at natural pauses so each part is SEG_MIN..SEG_MAX long. */
export async function findCuts(file, duration) {
  const log = await analyze(['-i', file, '-af', 'silencedetect=noise=-35dB:d=0.25', '-f', 'null', '-']);
  const quiet = [];
  const re = /silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/g;
  for (let m; (m = re.exec(log));) {
    const a = Math.max(0, +m[1]), b = +m[2];
    quiet.push({ at: (a + b) / 2, len: b - a });
  }
  const cuts = [];
  let start = 0;
  while (duration - start > SEG_MAX) {
    // prefer the longest pause in the window (a sentence break), then the later one
    const options = quiet.filter((q) => q.at > start + SEG_MIN && q.at <= start + SEG_MAX)
      .sort((x, y) => y.len - x.len || y.at - x.at);
    const cut = options.length ? options[0].at : start + SEG_MAX;
    cuts.push(+cut.toFixed(3));
    start = cut;
  }
  return cuts;
}

/**
 * Re-voice a recording (audio or video) in a cloned voice, keeping its words, timing and emotion.
 * req: { provider:'local'|'hf', voiceId, source, title, replaceVideo, hfToken }
 * Returns { path (wav), mp3, video (mp4 with the new voice, if requested), seconds, parts, done, partial, warning }
 */
export async function convertRecording(req, { outDir, onProgress, signal } = {}) {
  const v = getVoice(req.voiceId);
  const provider = req.provider === 'local' ? 'local' : 'hf';
  const info = await probe(req.source).catch(() => null);
  if (!info?.hasAudio) throw new Error('That file has no audio to convert.');
  if (info.duration > 3600) throw new Error('That recording is over an hour long. Split it into shorter parts first.');

  onProgress?.(0.01, 'Preparing the recording…');
  const full = tmpFile('.wav');
  await runFFmpeg(['-i', req.source, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', full]);
  const duration = (await probe(full)).duration;
  const cuts = await findCuts(full, duration);
  const bounds = [0, ...cuts, duration];
  const segs = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const f = tmpFile('.wav');
    await runFFmpeg(['-ss', String(bounds[i]), '-t', String(bounds[i + 1] - bounds[i]), '-i', full, '-c:a', 'pcm_s16le', f]);
    segs.push(f);
  }

  let convert;
  if (provider === 'local') {
    onProgress?.(0.02, 'Starting the voice engine on this PC…');
    const eng = await local.start({ onProgress: (msg) => onProgress?.(0.02, msg) });
    convert = async (seg, sig) => {
      const r = await fetch(`${eng.url}/vc`, {
        method: 'POST', signal: sig, headers: { 'Content-Type': 'application/json', 'X-Mabrig-Token': eng.token },
        body: JSON.stringify({ source_path: seg, ref_path: v.reference }),
      });
      if (!r.ok) {
        let msg = `${r.status}`;
        try { msg = (await r.json()).detail || msg; } catch { /* not json */ }
        throw new Error(`Voice engine: ${msg}`);
      }
      const f = tmpFile('.wav');
      fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
      return f;
    };
  } else {
    const spec = VOICE_SPACES.vc;
    onProgress?.(0.02, 'Connecting to the free cloud voice converter…');
    const base = await spaceHost(spec.id, req.hfToken).catch((e) => {
      throw new Error(`The cloud voice converter isn't reachable (${e.message}). Use “This PC”, or try again later.`);
    });
    const ref = await uploadFile(base, req.hfToken, v.reference);
    convert = async (seg, sig, i, n) => {
      const source = await uploadFile(base, req.hfToken, seg);
      const res = await callSpace(spec, req.hfToken, spec.build({ source, ref }), sig,
        (ev) => ev === 'heartbeat' && onProgress?.(0.03 + i / n * 0.9, `Part ${i + 1} of ${n}: waiting for the cloud converter…`))
        .catch((e) => { throw new Error(voiceFriendly(e.message)); });
      const f = tmpFile('.wav');
      await downloadFileData(res.base, req.hfToken, Array.isArray(res.out) ? res.out[0] : res.out, f);
      return f;
    };
  }

  const done = [];
  let warning = null;
  for (let i = 0; i < segs.length; i++) {
    if (signal?.aborted) throw new Error('Cancelled');
    onProgress?.(0.03 + i / segs.length * 0.9, `Converting part ${i + 1} of ${segs.length}…`);
    try {
      done.push(await convert(segs[i], signal, i, segs.length));
    } catch (e) {
      if (signal?.aborted || e.message === 'Cancelled') throw new Error('Cancelled');
      if (!done.length) throw e;
      warning = `Stopped after part ${done.length} of ${segs.length}: ${e.message}`;
      break;
    }
  }

  onProgress?.(0.95, 'Joining the parts');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const name = sanitize(req.title) || sanitize(path.parse(req.source).name) || 'Converted';
  const base = path.join(outDir, `${name} (${sanitize(v.name) || 'my voice'}) ${stamp}`);
  const ins = done.flatMap((f) => ['-i', f]);
  const chains = done.map((_, i) => `[${i}:a]aformat=sample_rates=24000:channel_layouts=mono[a${i}]`).join(';');
  await runFFmpeg([...ins, '-filter_complex',
    `${chains};${done.map((_, i) => `[a${i}]`).join('')}concat=n=${done.length}:v=0:a=1,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[out]`,
    '-map', '[out]', '-c:a', 'pcm_s16le', `${base}.wav`]);
  await runFFmpeg(['-i', `${base}.wav`, '-c:a', 'libmp3lame', '-b:a', '192k', `${base}.mp3`]).catch(() => null);

  let video = null;
  if (req.replaceVideo && info.type === 'video') {
    onProgress?.(0.98, 'Putting the new voice into a copy of the video');
    video = `${base}.mp4`;
    const mux = (vcodec) => runFFmpeg(['-i', req.source, '-i', `${base}.wav`, '-map', '0:v:0', '-map', '1:a:0',
      ...vcodec, '-af', 'apad', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', video]);
    await mux(['-c:v', 'copy']).catch(() => mux(['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']));
  }

  for (const f of [full, ...segs, ...done]) fs.rm(f, { force: true }, () => {});
  const seconds = (await probe(`${base}.wav`)).duration;
  onProgress?.(1, 'Done');
  return {
    path: `${base}.wav`, mp3: fs.existsSync(`${base}.mp3`) ? `${base}.mp3` : null, video, seconds,
    parts: segs.length, done: done.length, partial: done.length < segs.length, warning, provider, voice: v.name, converted: true,
  };
}

async function hfSpeaker(v, model, s, token, onProgress, signal) {
  const spec = model === 'multilingual' ? VOICE_SPACES.multi : VOICE_SPACES.en;
  onProgress?.(0.01, 'Connecting to Hugging Face…');
  const base = await spaceHost(spec.id, token);
  const ref = await uploadFile(base, token, v.reference); // upload once, reuse for every chunk
  return async (text, seed, sig, i, n) => {
    const res = await callSpace(spec, token, spec.build({ text, ref, ...s, seed: seed == null ? 0 : seed + 1 }), sig ?? signal,
      (ev) => ev === 'heartbeat' && onProgress?.(i / n * 0.94, `Part ${i + 1} of ${n}: waiting for a free Hugging Face GPU…`))
      .catch((e) => { throw new Error(voiceFriendly(e.message)); });
    const fd = Array.isArray(res.out) ? res.out[0] : res.out;
    const file = tmpFile('.wav');
    await downloadFileData(res.base, token, fd, file);
    return file;
  };
}

async function localSpeaker(v, model, s, onProgress) {
  onProgress?.(0.01, 'Starting the voice engine on this PC…');
  const eng = await local.start({ onProgress: (msg) => onProgress?.(0.02, msg) });
  return async (text, seed, signal) => {
    const r = await fetch(`${eng.url}/tts`, {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'X-Mabrig-Token': eng.token },
      body: JSON.stringify({ text, ref_path: v.reference, engine: model, language: s.language,
        exaggeration: s.exaggeration, cfg_weight: s.cfg, temperature: s.temperature, seed }),
    });
    if (!r.ok) {
      let msg = `${r.status}`;
      try { msg = (await r.json()).detail || msg; } catch { /* not json */ }
      throw new Error(`Voice engine: ${msg}`);
    }
    const file = tmpFile('.wav');
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    return file;
  };
}

export function voiceFriendly(msg = '') {
  if (/quota|exceeded|GPU duration|ZeroGPU|used today/i.test(msg)) {
    return "You've used today's free Hugging Face GPU time. Wait for it to reset, add a Hugging Face token (free accounts get more), or switch to “This PC” to run offline.";
  }
  return msg;
}

export { local };
