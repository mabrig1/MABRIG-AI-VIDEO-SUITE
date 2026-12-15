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

/* ---------------- Video (MP4, WebM, MOV) ----------------
   Every frame goes through the same GPU engine as a still image. Mediabunny
   (mediabunny.js, MPL-2.0) reads the container and writes the new one through
   the browser's own WebCodecs encoders, so nothing is uploaded. The sound is
   copied across untouched when the output container can hold it, and
   re-encoded otherwise. */
export const VIDEO_STEPS = [7680, 3840, 2560, 1920, 1280];
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Size options a video job may fall back to, largest first: the requested
 *  size, then each standard width below it. 4:2:0 video needs even sizes. */
export function videoSizes(srcW, srcH, mode){
  const t = targetSize(srcW, srcH, mode, null);
  const out = [{ w: even(t.w), h: even(t.h) }];
  for (const cw of VIDEO_STEPS){
    if (cw >= out[0].w) continue;
    out.push({ w: even(cw), h: even(srcH * (cw / srcW)) });
  }
  return out;
}

async function pickVideoOutput(MB, sizes){
  // MP4 first (plays everywhere), then WebM (Chromium builds without H.264).
  const formats = [new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), new MB.WebMOutputFormat()];
  for (const size of sizes){
    for (const format of formats){
      const codec = await MB.getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(),
                                                         { width: size.w, height: size.h });
      if (codec) return { format, codec, ...size };
    }
  }
  return null;
}

/** `file` is a Blob/File holding MP4, WebM or MOV. */
export async function upscaleVideo(file, ctl, progress = () => {}){
  if (typeof VideoEncoder === 'undefined')
    throw new Error('This browser cannot encode video. Try a current Chrome, Edge or Safari.');
  progress(0.01, 'Loading video tools…');
  const MB = await import('./mediabunny.js');
  const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('No video track found in this file.');
  if (!(await track.canDecode())) throw new Error(`This browser cannot decode ${track.codec || 'this'} video.`);
  const srcW = track.displayWidth, srcH = track.displayHeight;
  const duration = await input.computeDuration();

  const sizes = videoSizes(srcW, srcH, ctl.mode);
  const eng = getEngine();
  const fit = sizes.filter(s => s.w <= eng.limit && s.h <= eng.limit);
  const out = await pickVideoOutput(MB, fit);
  if (!out) throw new Error('This browser cannot encode video at any of the sizes tried.');
  const { w, h, format, codec } = out;
  const capped = w < sizes[0].w;
  progress(0.02, 'Upscaling video…', { srcW, srcH, w, h, seconds: duration });

  const target = new MB.BufferTarget();
  const output = new MB.Output({ format, target });
  let frames = 0;
  const conversion = await MB.Conversion.init({
    input, output, showWarnings: false,
    video: {
      codec, forceTranscode: true, quality: MB.QUALITY_HIGH,
      // bake rotation into the pixels, so the frames we get are upright
      allowTransformationMetadata: false,
      processedWidth: w, processedHeight: h,
      process: (sample) => {
        const frame = sample.toVideoFrame();
        let res;
        try { res = eng.upscale(frame, w, h, ctl); } finally { frame.close(); }
        frames++;
        return new MB.VideoSample(res.data, { format: 'RGBA', codedWidth: w, codedHeight: h,
                                              timestamp: sample.timestamp, duration: sample.duration });
      }
    }
  });
  if (!conversion.isValid){
    const why = conversion.discardedTracks.map(d => `${d.track.type}: ${d.reason}`).join(', ');
    throw new Error('This video cannot be converted here' + (why ? ` (${why}).` : '.'));
  }
  const audioDropped = conversion.discardedTracks.some(d => d.track.type === 'audio');
  conversion.onProgress = (p) => progress(0.02 + 0.96 * p, `Upscaling video… ${Math.round(p * 100)}%`);
  await conversion.execute();
  const blob = new Blob([target.buffer], { type: format.mimeType });
  return { blob, w, h, srcW, srcH, capped, frames, codec, ext: format.fileExtension,
           audioDropped, seconds: duration };
}
