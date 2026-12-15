/* Upscale jobs: decode -> engine -> encode. Runs inside worker.js (normal case)
   or on the main thread when the browser cannot give a worker a WebGL2
   OffscreenCanvas. No DOM access, so it is the same code either way. */
import { createEngine } from './engine.js';

export const MAX_GIF_WIDTH = 1920;
let engine = null;
export function getEngine(){
  if (!engine) engine = createEngine();
  return engine;
}

export function targetSize(srcW, srcH, mode, capWidth){
  let w, h;
  if (mode === 'x2'){ w = srcW * 2; h = srcH * 2; }
  else if (mode === 'x4'){ w = srcW * 4; h = srcH * 4; }
  else { w = parseInt(mode, 10); h = Math.round(srcH * (w / srcW)); }
  if (capWidth && w > capWidth){
    w = capWidth;
    h = Math.round(srcH * (w / srcW));
  }
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

function encode(px, w, h, type, quality){
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
  return c.convertToBlob({ type, quality });
}

/** Still image. `file` is a Blob/File. */
export async function upscaleImage(file, ctl, progress = () => {}){
  progress(0.1, 'Decoding…');
  const bmp = await createImageBitmap(file);
  const { w, h } = targetSize(bmp.width, bmp.height, ctl.mode, null);
  progress(0.3, 'Upscaling on GPU…', { srcW: bmp.width, srcH: bmp.height, w, h });
  const out = getEngine().upscale(bmp, w, h, ctl);
  const srcW = bmp.width, srcH = bmp.height;
  bmp.close();
  progress(0.8, 'Encoding…');
  const quality = ctl.fmt === 'image/png' ? undefined : 0.92;
  const blob = await encode(out.data, w, h, ctl.fmt, quality);
  if (!blob) throw new Error('The browser could not encode the output image.');
  return { blob, w, h, srcW, srcH, stats: out.stats };
}

/** GIF loop count as ImageDecoder reports it -> gifenc's `repeat`.
 *  ImageDecoder: Infinity = loop forever, 0 = no NETSCAPE block (play once),
 *  n = repeat n more times. gifenc: 0 = forever, -1 = no NETSCAPE block, n = n. */
export function gifRepeat(repetitionCount){
  if (repetitionCount === Infinity) return 0;
  if (!repetitionCount) return -1;
  return repetitionCount;
}

/** One upscaled RGBA frame -> [indexed pixels, frame options] for gifenc.
 *  GIF transparency is one bit: a frame with any pixel under half opacity gets
 *  a palette with a transparent entry (alpha thresholded at 128) instead of
 *  being flattened onto black. Every frame is the full composited picture, so
 *  each is disposed to background (2): otherwise the previous frame would show
 *  through the transparent pixels of the next. */
export function gifFrame(rgba, quantize, applyPalette){
  let clear = false;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] < 128){ clear = true; break; }
  if (!clear){
    const palette = quantize(rgba, 256, { format: 'rgb565' });
    return [applyPalette(rgba, palette, 'rgb565'), { palette, dispose: 2 }];
  }
  const palette = quantize(rgba, 256, { format: 'rgba4444', oneBitAlpha: 127, clearAlpha: true });
  let transparentIndex = palette.findIndex(c => c[3] === 0);
  if (transparentIndex < 0){                  // cannot happen with clearAlpha, but be safe
    transparentIndex = Math.min(palette.length, 255);
    palette[transparentIndex] = [0, 0, 0, 0];
  }
  return [applyPalette(rgba, palette, 'rgba4444'), { palette, transparent: true, transparentIndex, dispose: 2 }];
}

export async function decodeGif(buffer){
  if (typeof ImageDecoder === 'undefined')
    throw new Error('This browser cannot decode animated GIFs. Try Chrome, Edge, or Safari 17+.');
  const dec = new ImageDecoder({ data: buffer, type: 'image/gif' });
  await dec.tracks.ready;
  try { await dec.completed; } catch (_) { /* some builds resolve lazily */ }
  const track = dec.tracks.selectedTrack;
  const total = track.frameCount || 1;
  const frames = [];
  for (let i = 0; i < total; i++){
    let res;
    try { res = await dec.decode({ frameIndex: i }); }
    catch (_) { break; }
    // VideoFrame duration is in microseconds. Keep the GIF's own delay; only a
    // frame with no timing at all gets the 100 ms browsers would show it for.
    const us = res.image.duration;
    frames.push({ image: res.image, delay: us == null ? 100 : Math.round(us / 1000) });
  }
  dec.close();
  if (!frames.length) throw new Error('No frames could be read from this GIF.');
  return { frames, repetitionCount: track.repetitionCount };
}

/** Animated GIF. `buffer` is an ArrayBuffer of the file. */
export async function upscaleGif(buffer, ctl, progress = () => {}){
  progress(0.05, 'Reading GIF…');
  const { frames, repetitionCount } = await decodeGif(buffer);
  const f0 = frames[0].image;
  const srcW = f0.displayWidth || f0.codedWidth;
  const srcH = f0.displayHeight || f0.codedHeight;
  const { w, h } = targetSize(srcW, srcH, ctl.mode, MAX_GIF_WIDTH);
  const uncapped = targetSize(srcW, srcH, ctl.mode, null);
  const capped = uncapped.w > w;
  progress(0.06, 'Loading encoder…', { srcW, srcH, w, h, frames: frames.length });

  const { GIFEncoder, quantize, applyPalette } = await import('./gifenc.js');
  const enc = GIFEncoder();
  const repeat = gifRepeat(repetitionCount);
  const eng = getEngine();
  for (let i = 0; i < frames.length; i++){
    const fr = frames[i];
    const out = eng.upscale(fr.image, w, h, ctl);
    fr.image.close();
    const [indexed, opts] = gifFrame(out.data, quantize, applyPalette);
    enc.writeFrame(indexed, w, h, { ...opts, delay: fr.delay, repeat });
    progress(0.06 + 0.9 * ((i + 1) / frames.length), `Upscaling frame ${i + 1} of ${frames.length}…`);
    // main-thread fallback only: let the page paint between frames
    if (typeof document !== 'undefined') await new Promise(r => setTimeout(r, 0));
  }
  enc.finish();
  const blob = new Blob([enc.bytesView()], { type: 'image/gif' });
  return { blob, w, h, srcW, srcH, capped, frames: frames.length,
           delays: frames.map(f => f.delay), repeat };
}
