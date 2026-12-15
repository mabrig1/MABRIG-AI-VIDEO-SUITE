/* Off-main-thread upscaling: WebGL2 on an OffscreenCanvas inside this module
   worker, so a long GIF never freezes the page. Messages:
     in : { id, kind: 'image' | 'gif' | 'video', file, ctl }
     out: { type: 'ready', ok, limit, precision, error? }
          { id, type: 'progress', p, msg, info? }
          { id, type: 'done', result } | { id, type: 'error', message } */
import { getEngine, upscaleImage, upscaleGif, upscaleVideo } from './jobs.js';

let ready;
try {
  const e = getEngine();
  if (e.supported){
    // Warm-up: drivers compile shaders on first draw. Doing it now, while the
    // page is idle, keeps that stall out of the user's first job.
    const px = new ImageData(2, 2);
    e.upscale(px, 4, 4, { denoise: true, sharpen: 0.5 });
    e.upscale(px, 4, 4, { sharpen: 0 });
  }
  ready = e.supported ? { ok: true, limit: e.limit, precision: e.precision }
                      : { ok: false, error: 'no WebGL2 on OffscreenCanvas in a worker' };
} catch (err) {
  ready = { ok: false, error: String(err && err.message || err) };
}
self.postMessage({ type: 'ready', ...ready });

// One job at a time: they share one GPU context.
let chain = Promise.resolve();
self.onmessage = (ev) => {
  const { id, kind, file, ctl } = ev.data;
  chain = chain.then(async () => {
    const progress = (p, msg, info) => self.postMessage({ id, type: 'progress', p, msg, info });
    try {
      const result = kind === 'gif' ? await upscaleGif(await file.arrayBuffer(), ctl, progress)
                   : kind === 'video' ? await upscaleVideo(file, ctl, progress)
                   : await upscaleImage(file, ctl, progress);
      self.postMessage({ id, type: 'done', result });
    } catch (err) {
      self.postMessage({ id, type: 'error', message: String(err && err.message || err) });
    }
  });
};
