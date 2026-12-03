// Hugging Face ZeroGPU provider: generates video on public Wan 2.2 Spaces using the
// user's own Hugging Face token (their free daily ZeroGPU minutes, or PRO minutes).
// Long videos are chained the same way as the GPU worker: each ~5 s shot starts
// from the last frame of the previous one, then everything is joined with FFmpeg.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { runFFmpeg, probe, tmpFile } from './ffmpeg.js';

export const HF_SPACES = {
  t2v: {
    id: 'Upsampler/wan-2-2-5b-video', api: 'generate_video', fps: 24, maxSeconds: 8,
    label: 'Wan 2.2 5B (text or image → video)',
    // inputs: image|null, prompt, height, width, negative, duration, guidance, steps, seed, randomize
    build: ({ image, prompt, w, h, seconds, seed }) => [image, prompt, h, w, NEG, seconds, 0, 4, Math.max(0, seed), seed < 0],
  },
  i2v: {
    id: 'zerogpu-aoti/wan2-2-fp8da-aoti-faster', api: 'generate_video', fps: 16, maxSeconds: 5,
    label: 'Wan 2.2 14B Fast (image → video, higher quality)',
    // inputs: image, prompt, steps, negative, duration, guidance, guidance_2, seed, randomize
    build: ({ image, prompt, seconds, seed }) => [image, prompt, 6, NEG, seconds, 1, 1, Math.max(0, seed), seed < 0],
  },
};
const NEG = 'overexposed, static, blurry details, subtitles, watermark, text, worst quality, low quality, JPEG artifacts, ugly, deformed, extra fingers, poorly drawn hands, poorly drawn face, malformed limbs, still frame, messy background';

const SIZES = {
  '480p': { '16:9': [832, 480], '9:16': [480, 832], '1:1': [640, 640], '4:5': [576, 704] },
  '720p': { '16:9': [1280, 704], '9:16': [704, 1280], '1:1': [960, 960], '4:5': [768, 960] },
};

const hdr = (token, extra = {}) => ({ ...(token ? { Authorization: `Bearer ${token}` } : {}), 'User-Agent': 'MabrigAIVideoSuite', ...extra });
export const friendly = (msg = '') => {
  if (/quota|exceeded|GPU duration|ZeroGPU/i.test(msg)) {
    return "You've used today's free Hugging Face GPU time. It resets 24 hours after first use. Hugging Face PRO gives much more, or switch to the Kaggle/Modal worker.";
  }
  if (/401|unauthor|invalid.*token/i.test(msg)) return 'Hugging Face rejected the token. Create a "Read" token at huggingface.co/settings/tokens.';
  if (/sleeping|paused|building|503|starting/i.test(msg)) return 'That Hugging Face Space is asleep or starting. Try again in a minute, or choose another Space in Settings.';
  return msg;
};

/** Check the token belongs to a real account (and whether it is PRO). */
export async function hfWhoAmI(token) {
  const r = await fetch('https://huggingface.co/api/whoami-v2', { headers: hdr(token), signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(friendly(`${r.status} invalid token`));
  const j = await r.json();
  return { name: j.name, pro: !!j.isPro };
}

export async function spaceHost(id, token) {
  if (/^https?:\/\//.test(id)) return id.replace(/\/$/, ''); // direct URL (self-hosted Gradio app)
  try {
    const r = await fetch(`https://huggingface.co/api/spaces/${id}/host`, { headers: hdr(token) });
    if (r.ok) { const j = await r.json(); if (j.host) return j.host.replace(/\/$/, ''); }
  } catch { /* fall back */ }
  return `https://${id.toLowerCase().replace(/[/._]/g, '-')}.hf.space`;
}

export async function uploadFile(base, token, file) {
  const fd = new FormData();
  fd.append('files', new Blob([fs.readFileSync(file)]), path.basename(file));
  const r = await fetch(`${base}/gradio_api/upload`, { method: 'POST', headers: hdr(token), body: fd });
  if (!r.ok) throw new Error(friendly(`Upload to Space failed (${r.status})`));
  const [p] = await r.json();
  return { path: p, orig_name: path.basename(file), meta: { _type: 'gradio.FileData' } };
}

/** One Gradio call over the documented REST API: POST /call/<api> then read the SSE result stream. */
export async function callSpace(spec, token, data, signal, onBeat) {
  const base = await spaceHost(spec.id, token);
  const fixed = await Promise.all(data.map(async (d) => (d && d.__file ? uploadFile(base, token, d.__file) : d)));
  const r = await fetch(`${base}/gradio_api/call/${spec.api}`, {
    method: 'POST', signal, headers: hdr(token, { 'Content-Type': 'application/json' }), body: JSON.stringify({ data: fixed }),
  });
  if (!r.ok) throw new Error(friendly(`${spec.id}: ${r.status} ${await r.text().catch(() => '')}`));
  const { event_id: eid } = await r.json();
  const s = await fetch(`${base}/gradio_api/call/${spec.api}/${eid}`, { signal, headers: hdr(token) });
  if (!s.ok) throw new Error(friendly(`${spec.id}: ${s.status}`));
  let buf = '', event = '';
  for await (const chunk of s.body) {
    buf += Buffer.from(chunk).toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('event:')) { event = line.slice(6).trim(); onBeat?.(event); }
      else if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (event === 'complete') return { base, out: JSON.parse(payload) };
        if (event === 'error') throw new Error(friendly(payload && payload !== 'null' ? payload : 'The Space returned an error (often: GPU quota used up, or the Space is busy).'));
      }
    }
  }
  throw new Error('The Space closed the connection before finishing.');
}

export async function downloadFileData(base, token, fd, dest) {
  const url = fd?.url || (fd?.path ? `${base}/gradio_api/file=${fd.path}` : null);
  if (!url) throw new Error('The Space did not return a video.');
  const r = await fetch(url, { headers: hdr(token) });
  if (!r.ok) throw new Error(`Could not download the result (${r.status})`);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest));
  return dest;
}

async function lastFrame(video) {
  const png = tmpFile('.png');
  await runFFmpeg(['-sseof', '-0.25', '-i', video, '-update', '1', '-q:v', '2', png]);
  return png;
}

/**
 * Generate on Hugging Face ZeroGPU.
 * req: { hfToken, mode, prompt, scenes[], imagePath, seconds, resolution, aspect, seed, continuity, spaces? }
 */
export async function generateVideoHF(req, { outDir, onProgress, signal } = {}) {
  const { hfToken, mode = 't2v', imagePath, seconds = 10, resolution = '480p', aspect = '16:9', continuity = true } = req;
  if (!hfToken) throw new Error('Add your Hugging Face token first (Generate → Hugging Face).');
  if (mode === 'i2v' && !imagePath) throw new Error('Choose a start image for image-to-video.');
  const t2v = { ...HF_SPACES.t2v, ...(req.spaces?.t2v ? { id: req.spaces.t2v } : {}) };
  const i2v = { ...HF_SPACES.i2v, ...(req.spaces?.i2v ? { id: req.spaces.i2v } : {}) };
  const [w, h] = SIZES[resolution]?.[aspect] || SIZES['480p']['16:9'];
  const seg = 5;
  const n = Math.max(1, Math.ceil(seconds / seg - 1e-6));
  const prompts = (req.scenes || []).map((s) => s.trim()).filter(Boolean);
  const base = (req.prompt || '').trim();
  const list = prompts.length ? prompts : [base];
  const seed0 = req.seed >= 0 ? req.seed : Math.floor(Math.random() * 2 ** 31);
  const parts = [];
  let start = imagePath;

  for (let k = 0; k < n; k++) {
    if (signal?.aborted) throw new Error('Cancelled');
    const scene = list[k % list.length];
    const prompt = !base || scene === base ? scene : `${base}. ${scene}`;
    const len = Math.min(seg, seconds - k * seg);
    const useI2V = !!start;
    const spec = useI2V ? i2v : t2v;
    const segSec = Math.max(1.5, Math.min(len, spec.maxSeconds));
    onProgress?.((k + 0.1) / n * 0.95, `Shot ${k + 1} of ${n} on Hugging Face (${spec.id.split('/')[1]})`);
    let res;
    try {
      res = await callSpace(spec, hfToken, spec.build({ image: start ? { __file: start } : null, prompt, w, h, seconds: segSec, seed: seed0 + k }), signal,
        (ev) => onProgress?.((k + 0.5) / n * 0.95, `Shot ${k + 1} of ${n}: ${ev === 'heartbeat' ? 'waiting for a free GPU…' : 'generating…'}`));
    } catch (e) {
      if (signal?.aborted) throw new Error('Cancelled');
      if (parts.length) { // keep what was made before the quota ran out
        onProgress?.(0.96, `Stopped after ${parts.length} shots: ${e.message}`);
        break;
      }
      throw e;
    }
    const clip = tmpFile('.mp4');
    await downloadFileData(res.base, hfToken, Array.isArray(res.out) ? res.out[0]?.video || res.out[0] : res.out, clip);
    parts.push(clip);
    start = continuity ? await lastFrame(clip) : (mode === 'i2v' ? imagePath : null);
    onProgress?.((k + 1) / n * 0.95, `Shot ${k + 1} of ${n} done`);
  }

  // Join: normalise size/fps (the two Spaces differ) and drop the repeated first frame of chained shots.
  onProgress?.(0.96, 'Joining shots');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const out = path.join(outDir, `Mabrig AI HF ${mode === 'i2v' ? 'Image-to-Video' : 'Text-to-Video'} ${stamp}.mp4`);
  const ins = parts.flatMap((p) => ['-i', p]);
  const chains = parts.map((_, i) => `[${i}:v]${i > 0 && continuity ? 'trim=start_frame=1,setpts=PTS-STARTPTS,' : ''}scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=24,setsar=1,format=yuv420p[v${i}]`);
  const graph = `${chains.join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[v]`;
  let total = 0;
  for (const p of parts) total += (await probe(p)).duration;
  await runFFmpeg([...ins, '-filter_complex', graph, '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-movflags', '+faststart', out], { duration: total });
  for (const p of parts) fs.rm(p, { force: true }, () => {});
  onProgress?.(1, 'Done');
  return { path: out, shots: parts.length, requestedShots: n };
}
