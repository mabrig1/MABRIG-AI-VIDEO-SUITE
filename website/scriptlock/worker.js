// Script Lock web: speech-to-text in the browser (Whisper via Transformers.js), word by word.
// The recording never leaves the device; only the AI model is downloaded (once, then cached).
import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

env.allowLocalModels = false;
const post = (m) => self.postMessage(m);
const r3 = (n) => Math.round(n * 1000) / 1000;
let asr = null;
let loadedKey = '';

/** Split audio into pieces of at most `maxS` seconds, cutting at the quietest moment near each limit. */
function splitAtPauses(audio, sr, maxS = 28, searchS = 6) {
  const segs = [];
  const frame = Math.round(sr * 0.05);
  let pos = 0;
  while (audio.length - pos > maxS * sr) {
    const from = pos + (maxS - searchS) * sr, to = pos + maxS * sr;
    let best = to, bestE = Infinity;
    for (let f = from; f + frame <= to; f += frame) {
      let e = 0;
      for (let k = f; k < f + frame; k++) e += audio[k] * audio[k];
      if (e < bestE) { bestE = e; best = f + (frame >> 1); }
    }
    segs.push([pos, best]);
    pos = best;
  }
  segs.push([pos, audio.length]);
  return segs.filter(([a, b]) => b - a > sr * 0.3);
}

self.onmessage = async (e) => {
  if (e.data?.type !== 'run') return;
  const { audio, sr, model, language, gpu } = e.data;
  try {
    const key = `${model}|${gpu ? 'gpu' : 'cpu'}`;
    if (!asr || loadedKey !== key) {
      const files = {};
      post({ type: 'status', msg: 'Getting the speech AI ready…' });
      asr = await pipeline('automatic-speech-recognition', `onnx-community/whisper-${model}_timestamped`, {
        device: gpu ? 'webgpu' : 'wasm',
        dtype: gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
        progress_callback: (p) => {
          if (p.status !== 'progress' || !p.total) return;
          files[p.file] = { loaded: p.loaded, total: p.total };
          const v = Object.values(files);
          post({ type: 'download', loaded: v.reduce((a, x) => a + x.loaded, 0), total: v.reduce((a, x) => a + x.total, 0) });
        },
      });
      loadedKey = key;
    }
    const segs = splitAtPauses(audio, sr);
    const words = [];
    post({ type: 'progress', done: 0, total: segs.length, words: 0 });
    for (let i = 0; i < segs.length; i++) {
      const [a, b] = segs[i];
      const out = await asr(audio.subarray(a, b), { return_timestamps: 'word', ...(language ? { language, task: 'transcribe' } : {}) });
      const off = a / sr;
      for (const c of out.chunks || []) {
        const text = String(c.text || '').trim();
        if (!text || !/[\p{L}\p{N}]/u.test(text)) continue;
        const s = c.timestamp?.[0] ?? 0;
        const en = c.timestamp?.[1] ?? s + 0.3;
        words.push({ text, start: r3(off + s), end: r3(off + Math.max(en, s)) });
      }
      post({ type: 'progress', done: i + 1, total: segs.length, words: words.length });
    }
    post({ type: 'done', words });
  } catch (err) {
    post({ type: 'error', message: String(err?.message || err) });
  }
};
