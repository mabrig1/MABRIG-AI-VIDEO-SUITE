// AI video generation client: talks to the Mabrig GPU worker (gpu-worker/server.py)
// running on a free/cheap cloud GPU (Kaggle, Modal, Colab-standalone, any CUDA box).
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const clean = (u = '') => u.trim().replace(/\/+$/, '');
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(new Error('Cancelled')); }, { once: true });
});

async function api(base, token, route, { method = 'GET', body, signal, raw = false } = {}) {
  const res = await fetch(clean(base) + route, {
    method, signal,
    headers: { Authorization: `Bearer ${token || ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}), 'User-Agent': 'MabrigAIVideoSuite' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { const j = await res.json(); msg = j.detail?.[0]?.msg || j.detail || msg; } catch { /* not json */ }
    if (res.status === 401) msg = 'Wrong access token — copy it again from the notebook.';
    if (res.status === 530 || res.status === 502) msg = 'The GPU worker is offline. Is the notebook still running?';
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return raw ? res : res.json();
}

/** Check a worker URL. Returns the /health payload (gpu, state, sec_per_step, max_seconds…). */
export async function workerHealth(url) {
  if (!/^https?:\/\//.test(clean(url))) throw new Error('Paste the full worker URL, starting with https://');
  const h = await api(url, '', '/health', { signal: AbortSignal.timeout(20000) });
  if (h.service !== 'mabrig-gpu-worker') throw new Error('That URL is not a Mabrig GPU worker.');
  return h;
}

/** Rough time estimate in seconds, using the worker's measured speed when available. */
export function estimateSeconds(health, { seconds = 10, segment_seconds = 5, steps = 25 }) {
  const segs = Math.ceil(seconds / segment_seconds);
  const sps = health?.sec_per_step || null;
  return sps ? Math.round(segs * steps * sps) : null;
}

/**
 * Generate a video on the worker and download it.
 * req: { url, token, mode:'t2v'|'i2v', prompt, scenes[], imagePath, seconds, resolution, aspect, steps, guidance, seed, continuity }
 */
export async function generateVideo(req, { outDir, onProgress, signal } = {}) {
  const { url, token, imagePath, ...body } = req;
  if (body.mode === 'i2v') {
    if (!imagePath) throw new Error('Choose a start image for image-to-video.');
    body.image_b64 = fs.readFileSync(imagePath).toString('base64');
  }
  const job = await api(url, token, '/jobs', { method: 'POST', body, signal });
  onProgress?.(0.01, 'Sent to the GPU worker');
  let st = job;
  let failures = 0;
  try {
    for (;;) {
      await sleep(4000, signal);
      try {
        st = await api(url, token, `/jobs/${job.id}`, { signal });
        failures = 0;
      } catch (e) {
        if (signal?.aborted) throw e;
        if (++failures > 15) throw new Error(`Lost contact with the GPU worker: ${e.message}`);
        onProgress?.(st.progress * 0.97, `Reconnecting to worker… (${failures})`);
        continue;
      }
      const eta = st.eta_seconds ? ` · ~${Math.max(1, Math.round(st.eta_seconds / 60))} min left` : '';
      onProgress?.(Math.min(0.97, st.progress * 0.97), `${st.message}${eta}`);
      if (st.status === 'done') break;
      if (st.status === 'error') throw new Error(st.error || 'Generation failed on the worker');
      if (st.status === 'cancelled') throw new Error('Cancelled');
    }
  } catch (e) {
    if (signal?.aborted || e.message === 'Cancelled') {
      await api(url, token, `/jobs/${job.id}/cancel`, { method: 'POST' }).catch(() => {});
      throw new Error('Cancelled');
    }
    throw e;
  }

  onProgress?.(0.97, 'Downloading video');
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const out = path.join(outDir, `Mabrig AI ${body.mode === 'i2v' ? 'Image-to-Video' : 'Text-to-Video'} ${stamp}.mp4`);
  const res = await api(url, token, `/jobs/${job.id}/video`, { signal, raw: true });
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(out));
  onProgress?.(1, 'Done');
  return { path: out, seconds: body.seconds, jobId: job.id };
}
