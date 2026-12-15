// Upscaler (website/upscaler/) correctness in headless Chromium.
// WebGL2 runs on SwiftShader, so no GPU is needed. Skips if Playwright is absent.
//   node --test test/upscaler.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer } from '../bench/upscaler/serve.mjs';
import { GIFEncoder, quantize, applyPalette } from '../website/upscaler/gifenc.js';

let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* skip below */ }
const skip = chromium ? false : 'playwright is not installed';

let server, origin, browser;
before(async () => {
  if (skip) return;
  ({ server, origin } = await startServer());
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); server?.close(); });

async function enginePage() {
  const page = await browser.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`${origin}/bench/upscaler/harness.html`);
  await page.waitForFunction(() => window.benchReady);
  await page.evaluate(async () => {
    const { createEngine } = await import('/upscaler/engine.js');
    const { GL } = await import('/bench/upscaler/engines/baseline.js');
    window.E = createEngine();
    window.mk = (w, h, f) => {
      const d = new ImageData(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const v = f(x, y); d.data.set(typeof v === 'number' ? [v, v, v, 255] : v, (y * w + x) * 4);
      }
      return createImageBitmap(d);
    };
    window.before = (bmp, W, H, o) => {
      const c = GL.run(bmp, bmp.width, bmp.height, W, H, o);
      const x = new OffscreenCanvas(W, H).getContext('2d'); x.drawImage(c, 0, 0);
      return x.getImageData(0, 0, W, H).data;
    };
  });
  return page;
}

// Edge response of a hard 40 -> 215 step, upscaled 4x, product defaults.
function edgeProbe(engine, opts) {
  return async (page) => page.evaluate(async ([engine, opts]) => {
    const bmp = await mk(64, 8, (x) => (x < 32 ? 40 : 215));
    const d = engine === 'before' ? before(bmp, 256, 32, opts) : E.upscale(bmp, 256, 32, opts).data;
    const row = [...Array(256)].map((_, x) => d[(16 * 256 + x) * 4]);
    const lo = row.findIndex((v) => v > 40 + 0.1 * 175), hi = row.findIndex((v) => v > 40 + 0.9 * 175);
    return { over: Math.max(...row) - 215, under: 40 - Math.min(...row),
             mid: (row[127] + row[128]) / 2, width: hi - lo };
  }, [engine, opts]);
}

test('edge overshoot stays within 3 levels at product defaults (was 21 with no anti-ringing)', { skip }, async () => {
  const page = await enginePage();
  const DEF = { denoise: true, sharpen: 0.55 };
  const b = await edgeProbe('before', DEF)(page);
  const a = await edgeProbe('after', DEF)(page);
  const raw = await edgeProbe('before', { ...DEF, sharpen: 0, antiRing: 0 })(page);
  assert.equal(Math.max(b.over, b.under), 3, 'baseline reproduces the documented 3 levels');
  assert.equal(Math.max(raw.over, raw.under), 21, 'baseline without anti-ringing reproduces 21 levels');
  assert.ok(Math.max(a.over, a.under) <= 3, `after: overshoot ${a.over}, undershoot ${a.under}`);
  // Linear light moves the edge midpoint from the gamma-space mean (127.5) towards
  // the light-linear mean of 40 and 215 (sRGB 159). That is the fix, not a regression.
  assert.ok(Math.abs(b.mid - 127.5) <= 1, `before midpoint ${b.mid}`);
  assert.ok(a.mid > 145 && a.mid < 165, `after midpoint ${a.mid}`);
  assert.ok(a.width <= b.width + 1, `edge did not get softer: ${a.width}px vs ${b.width}px`);
  await page.close();
});

test('with the upgrades switched off, the engine module matches the pre-upgrade engine', { skip }, async () => {
  const page = await enginePage();
  const r = await page.evaluate(async () => {
    const bmp = await mk(37, 23, (x, y) => [(x * 37 + y * 11) % 256, (x * x + y) % 256, (y * 9) % 256, 255]);
    const out = [];
    for (const o of [{ denoise: true, sharpen: 0.55 }, { sharpen: 0 }, { sharpen: 0, antiRing: 0 }]) {
      const a = E.upscale(bmp, 148, 92, { antiRing: 0.85, ...o, linear: false, premultiply: false, precision: '8bit' }).data, b = before(bmp, 148, 92, o);
      let max = 0; for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
      out.push(max);
    }
    return out;
  });
  r.forEach((m) => assert.ok(m <= 2, `max channel difference ${m}`));
});

test('linear-light resampling: 1px black/white checkerboard averages to sRGB ~188, not 128', { skip }, async () => {
  const page = await enginePage();
  const r = await page.evaluate(async () => {
    const bmp = await mk(64, 64, (x, y) => ((x + y) % 2 ? 255 : 0));
    const mean = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i]; return s / (d.length / 4); };
    return { after: mean(E.upscale(bmp, 32, 32, {}).data),
             gamma: mean(E.upscale(bmp, 32, 32, { linear: false }).data),
             before: mean(before(bmp, 32, 32, { sharpen: 0 })) };
  });
  assert.ok(Math.abs(r.after - 188) <= 2, `after ${r.after}`);
  assert.ok(Math.abs(r.before - 128) <= 2, `before ${r.before}`);
  assert.ok(Math.abs(r.gamma - 128) <= 2, `gamma-space switch ${r.gamma}`);
});

test('float16 intermediates are used when the GPU can render them; 8-bit fallback still works', { skip }, async () => {
  const page = await enginePage();
  const r = await page.evaluate(async () => {
    const bmp = await mk(256, 4, (x) => Math.round((x * 12) / 255));   // very dark, shallow ramp
    const run = (o) => {
      const o2 = E.upscale(bmp, 2048, 8, { sharpen: 0, ...o });
      const row = [...Array(2048)].map((_, x) => o2.data[(4 * 2048 + x) * 4]);
      let back = 0, max = 0;
      for (let x = 1; x < row.length; x++) { if (row[x] < row[x - 1]) back++; max = Math.max(max, row[x] - row[x - 1]); }
      return { precision: o2.stats.precision, back, max };
    };
    return { f16: run({}), fallback: run({ precision: '8bit' }) };
  });
  assert.equal(r.f16.precision, 'f16');
  assert.equal(r.fallback.precision, 'srgb8');
  assert.equal(r.f16.back, 0, 'ramp stays monotonic');
  assert.ok(r.f16.max <= 1, 'no banding jumps');
  assert.ok(r.fallback.max <= 1, 'sRGB-encoded 8-bit fallback does not band either');
});

test('premultiplied alpha: no dark fringe around an opaque shape on transparent black', { skip }, async () => {
  const page = await enginePage();
  const r = await page.evaluate(async () => {
    const bmp = await mk(16, 16, (x, y) => (x >= 4 && x < 12 && y >= 4 && y < 12 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const darkest = (d) => { let m = 255; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 8) m = Math.min(m, d[i]); return m; };
    const out = {};
    for (const [k, o] of [['def', { denoise: true, sharpen: 0.55 }], ['plain', { sharpen: 0 }]]) {
      out[k] = { after: darkest(E.upscale(bmp, 64, 64, o).data), before: darkest(before(bmp, 64, 64, o)) };
    }
    return out;
  });
  for (const k of ['def', 'plain']) {
    assert.ok(r[k].before < 100, `before (${k}) shows the fringe: ${r[k].before}`);
    assert.ok(r[k].after >= 250, `after (${k}): darkest visible pixel ${r[k].after}`);
  }
});

// ---------- end to end through the real page and its worker ----------

async function appPage() {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(`${origin}/upscaler/`);
  await page.waitForFunction(() => /GPU ready/.test(document.getElementById('gpuNote').textContent), null, { timeout: 30000 });
  return { page, errors };
}

async function runFile(page, file, mode) {
  await page.selectOption('#target', mode);
  await page.setInputFiles('#file', file);
  await page.waitForFunction(() => /^Done/.test(document.querySelector('.item .status')?.textContent || ''), null,
    { timeout: 120000 });
  return page.evaluate(async () => {
    const r = await fetch(document.querySelector('.item [data-role=after]').src);
    const buf = new Uint8Array(await r.arrayBuffer());
    let s = ''; for (const b of buf) s += String.fromCharCode(b);
    return { b64: btoa(s), type: r.headers.get('content-type') || '' };
  }).then(({ b64 }) => Buffer.from(b64, 'base64'));
}

test('the page upscales in a worker, keeps dimensions and orientation (no vertical flip)', { skip }, async () => {
  const { page, errors } = await appPage();
  assert.match(await page.textContent('#gpuNote'), /off the main thread/);
  // 40x30 PNG: top half red, bottom half blue, a green pixel in the top-left corner
  const png = await page.evaluate(async () => {
    const c = new OffscreenCanvas(40, 30), x = c.getContext('2d');
    x.fillStyle = '#f00'; x.fillRect(0, 0, 40, 15); x.fillStyle = '#00f'; x.fillRect(0, 15, 40, 15);
    x.fillStyle = '#0f0'; x.fillRect(0, 0, 4, 4);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s);
  });
  const out = await runFile(page, { name: 'flip.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, 'x4');
  const px = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const x = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d'); x.drawImage(bmp, 0, 0);
    const at = (X, Y) => [...x.getImageData(X, Y, 1, 1).data];
    return { w: bmp.width, h: bmp.height, corner: at(5, 5), top: at(80, 20), bottom: at(80, 110), right: at(150, 5) };
  }, out.toString('base64'));
  assert.deepEqual([px.w, px.h], [160, 120]);
  assert.ok(px.corner[1] > 200 && px.corner[0] < 60, `green marker stays top-left: ${px.corner}`);
  assert.ok(px.top[0] > 200 && px.top[2] < 60, `top is red: ${px.top}`);
  assert.ok(px.bottom[2] > 200 && px.bottom[0] < 60, `bottom is blue: ${px.bottom}`);
  assert.ok(px.right[0] > 200 && px.right[1] < 60, `no horizontal mirror: ${px.right}`);
  // fixed-width target keeps the aspect ratio
  const out2 = await (async () => { await page.reload(); await page.waitForFunction(() => /GPU ready/.test(document.getElementById('gpuNote').textContent));
    return runFile(page, { name: 'w.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, '1920'); })();
  assert.deepEqual([out2.readUInt32BE(16), out2.readUInt32BE(20)], [1920, 1440]);
  assert.deepEqual(errors, []);
  await page.close();
});

// --- GIF helpers (Node side) ---
function makeGif(frames, w, h, delays, repeat) {
  const enc = GIFEncoder();
  frames.forEach((rgba, i) => {
    const pal = quantize(rgba, 256);
    enc.writeFrame(applyPalette(rgba, pal), w, h, { palette: pal, delay: delays[i], repeat });
  });
  enc.finish();
  return Buffer.from(enc.bytesView());
}

/** Minimal GIF walker: frame count, per-frame delay (centiseconds), NETSCAPE loop count. */
export function parseGif(b) {
  assert.equal(b.toString('latin1', 0, 3), 'GIF');
  const w = b.readUInt16LE(6), h = b.readUInt16LE(8), flags = b[10];
  let p = 13 + ((flags & 0x80) ? 3 * (2 << (flags & 7)) : 0);
  const delays = []; let loop = null, frames = 0;
  const skipSub = () => { while (b[p]) p += b[p] + 1; p++; };
  for (;;) {
    const t = b[p++];
    if (t === 0x3b) break;
    if (t === 0x21) {
      const label = b[p++];
      if (label === 0xf9) { delays.push(b.readUInt16LE(p + 2)); p += b[p] + 1; skipSub(); continue; }
      if (label === 0xff && b.toString('latin1', p + 1, p + 12) === 'NETSCAPE2.0') loop = b.readUInt16LE(p + 14);
      p += b[p] + 1; skipSub(); continue;
    }
    if (t === 0x2c) {
      frames++;
      const f = b[p + 8]; p += 9;
      if (f & 0x80) p += 3 * (2 << (f & 7));
      p++; skipSub(); continue;
    }
    throw new Error('bad GIF block 0x' + t.toString(16) + ' at ' + (p - 1));
  }
  return { w, h, frames, delays, loop };
}

test('animated GIF: frame count, per-frame delays and loop count are preserved', { skip }, async () => {
  const W = 48, H = 32;
  const frames = [0, 1, 2, 3].map((k) => {
    const d = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { const x = i % W; d.set([(x * 5 + k * 60) & 255, k * 60, 255 - k * 60, 255], i * 4); }
    return d;
  });
  const delays = [30, 70, 150, 1000];               // ms; stored as 3, 7, 15, 100 cs
  const { page, errors } = await appPage();
  for (const [repeat, want] of [[0, 0], [3, 3], [-1, null]]) {   // forever, 3 repeats, play once
    const gif = makeGif(frames, W, H, delays, repeat);
    const src = parseGif(gif);
    assert.deepEqual([src.frames, src.delays, src.loop], [4, [3, 7, 15, 100], want]);
    await page.reload();
    await page.waitForFunction(() => /GPU ready/.test(document.getElementById('gpuNote').textContent));
    const out = parseGif(await runFile(page, { name: 'a.gif', mimeType: 'image/gif', buffer: gif }, 'x2'));
    assert.deepEqual([out.w, out.h], [96, 64]);
    assert.equal(out.frames, 4);
    assert.deepEqual(out.delays, src.delays, 'delays');
    assert.equal(out.loop, src.loop, `loop count for repeat=${repeat}`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('animated GIF with transparency stays transparent, frame by frame', { skip }, async () => {
  // transparent background, an opaque orange square that moves right each frame
  const W = 40, H = 30;
  const frames = [0, 1, 2].map((k) => {
    const d = new Uint8Array(W * H * 4);
    for (let y = 8; y < 22; y++) for (let x = 4 + 12 * k; x < 16 + 12 * k; x++) d.set([255, 128, 0, 255], (y * W + x) * 4);
    return d;
  });
  const enc = GIFEncoder();
  frames.forEach((rgba) => {
    const pal = quantize(rgba, 256, { format: 'rgba4444', oneBitAlpha: true });
    const ti = pal.findIndex((c) => c[3] === 0);
    enc.writeFrame(applyPalette(rgba, pal, 'rgba4444'), W, H,
      { palette: pal, delay: 100, repeat: 0, transparent: true, transparentIndex: ti, dispose: 2 });
  });
  enc.finish();
  const { page, errors } = await appPage();
  const out = await runFile(page, { name: 't.gif', mimeType: 'image/gif', buffer: Buffer.from(enc.bytesView()) }, 'x2');
  // every graphic control extension: transparency flag on, disposal 2 (restore to background)
  const gce = [];
  for (let i = 0; i + 3 < out.length; i++) if (out[i] === 0x21 && out[i + 1] === 0xf9 && out[i + 2] === 4) gce.push(out[i + 3]);
  assert.equal(gce.length, 3);
  for (const f of gce) assert.deepEqual([f & 1, (f >> 2) & 7], [1, 2], `GCE flags 0x${f.toString(16)}`);
  // decode with the browser: background transparent, square opaque, old position cleared
  const px = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dec = new ImageDecoder({ data: bytes, type: 'image/gif' });
    await dec.tracks.ready;
    const res = [];
    for (let i = 0; i < 3; i++){
      const { image } = await dec.decode({ frameIndex: i });
      const c = new OffscreenCanvas(image.displayWidth, image.displayHeight), x = c.getContext('2d');
      x.drawImage(image, 0, 0); image.close();
      const a = (X, Y) => x.getImageData(X, Y, 1, 1).data[3];
      // square k spans x 8+24k..32+24k, y 16..44 at 2x
      res.push({ corner: a(2, 2), inside: a(20 + 24 * i, 30), prev: i ? a(20 + 24 * (i - 1) - 6, 30) : null });
    }
    return res;
  }, out.toString('base64'));
  for (const [i, f] of px.entries()) {
    assert.equal(f.corner, 0, `frame ${i}: background transparent`);
    assert.equal(f.inside, 255, `frame ${i}: square opaque`);
    if (i) assert.equal(f.prev, 0, `frame ${i}: previous square position cleared`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('a GIF job does not block the main thread', { skip }, async () => {
  const W = 160, H = 90, N = 24;
  const frames = [...Array(N)].map((_, k) => {
    const d = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) d.set([(i * 7 + k * 13) & 255, (i >> 3) & 255, k * 10, 255], i * 4);
    return d;
  });
  const gif = makeGif(frames, W, H, frames.map(() => 50), 0);
  const { page } = await appPage();
  await page.evaluate(() => {
    window.__raf = []; window.__loop = [];
    let lr = performance.now(), ll = lr;
    const tick = (t) => { window.__raf.push(t - lr); lr = t; window.__rafId = requestAnimationFrame(tick); };
    window.__rafId = requestAnimationFrame(tick);
    window.__iv = setInterval(() => { const t = performance.now(); window.__loop.push(t - ll); ll = t; }, 10);
  });
  await page.selectOption('#target', '1920');
  await page.setInputFiles('#file', { name: 'long.gif', mimeType: 'image/gif', buffer: gif });
  await page.waitForFunction(() => /^Done/.test(document.querySelector('.item .status')?.textContent || ''), null,
    { timeout: 120000 });
  const g = await page.evaluate(() => {
    cancelAnimationFrame(window.__rafId); clearInterval(window.__iv);
    const r = window.__raf.slice(2), l = window.__loop.slice(2);
    return { loop: Math.max(...l), longFrames: r.filter((x) => x > 250).length, worstFrame: Math.max(...r) };
  });
  // The old engine ran every frame on the main thread: ~2.5 s event-loop stalls at
  // 1920 px under SwiftShader. Now the page's JS is never blocked. Under a software
  // GPU the compositor shares one GPU process with the worker, so the first frame's
  // texture set-up can still delay one paint; big passes are drawn in bands so the
  // rest of the job does not.
  assert.ok(g.loop < 150, `longest event-loop stall: ${g.loop.toFixed(0)} ms`);
  assert.ok(g.longFrames <= 1, `${g.longFrames} paints delayed > 250 ms (worst ${g.worstFrame.toFixed(0)} ms)`);
  await page.close();
});

// --- Video (needs ffmpeg/ffprobe on the test machine to make and inspect clips) ---
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
let hasFfmpeg = true;
try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { hasFfmpeg = false; }
const vskip = skip || (!hasFfmpeg && 'ffmpeg is not installed');

// 160x90 clip: top half red, bottom half blue, green square top-left; 10 frames, 1 s, with sound
function makeClip(dir, name, codecArgs, extra = []) {
  const src = join(dir, 'src_' + name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i',
    'color=red:s=160x90:r=10:d=1,drawbox=x=0:y=45:w=160:h=45:color=blue:t=fill,drawbox=x=0:y=0:w=12:h=12:color=lime:t=fill',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', ...codecArgs, '-pix_fmt', 'yuv420p', '-shortest', src]);
  if (!extra.length) return src;
  const out = join(dir, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...extra, '-i', src, '-c', 'copy', out]);
  return out;
}
function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_type,width,height,nb_read_frames:stream_side_data=rotation', '-of', 'json', file]));
  return { v: j.streams.find(s => s.codec_type === 'video'), a: j.streams.find(s => s.codec_type === 'audio') };
}
function firstFrame(file, w, h) {
  const d = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 << 20 });
  return (x, y) => [...d.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
}
async function runVideo(page, file, mode) {
  await page.selectOption('#target', mode);
  await page.setInputFiles('#file', file);
  await page.waitForFunction(() => /^Done/.test(document.querySelector('.item .status')?.textContent || '')
    || document.querySelector('.item .status.err'), null, { timeout: 300000 });
  const status = await page.textContent('.item .status');
  assert.match(status, /^Done/, status);
  const b64 = await page.evaluate(async () => {
    const b = new Uint8Array(await (await fetch(document.querySelector('.item video').src)).arrayBuffer());
    let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s);
  });
  return { buf: Buffer.from(b64, 'base64'), name: await page.textContent('.item [data-role=acts] .dims') };
}

test('video: WebM upscales to 720p with every frame, the sound and the right way up', { skip: vskip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'upv-'));
  const clip = makeClip(dir, 'in.webm', ['-c:v', 'libvpx-vp9', '-c:a', 'libopus']);
  const { page, errors } = await appPage();
  const { buf, name } = await runVideo(page, clip, '1280');
  const out = join(dir, 'out.' + name.split('.').pop()); writeFileSync(out, buf);
  const { v, a } = probe(out);
  assert.deepEqual([v.width, v.height], [1280, 720]);
  assert.equal(+v.nb_read_frames, 10, 'every frame kept');
  assert.ok(a, 'sound kept');
  const px = firstFrame(out, 1280, 720);
  assert.ok(px(30, 30)[1] > 180 && px(30, 30)[0] < 80, `green marker stays top-left: ${px(30, 30)}`);
  assert.ok(px(640, 150)[0] > 180 && px(640, 150)[2] < 80, `top is red: ${px(640, 150)}`);
  assert.ok(px(640, 600)[2] > 180 && px(640, 600)[0] < 80, `bottom is blue: ${px(640, 600)}`);
  assert.ok(px(1250, 30)[0] > 180, `no horizontal mirror: ${px(1250, 30)}`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('video: a rotated phone MP4 comes out upright, matching how players show the input', { skip: vskip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'upv-'));
  const clip = makeClip(dir, 'rot.mp4', ['-c:v', 'libx264', '-c:a', 'aac'], ['-display_rotation', '90']);
  const { page, errors } = await appPage();
  const { buf } = await runVideo(page, clip, 'x4');
  const out = join(dir, 'out.mp4'); writeFileSync(out, buf);
  const { v, a } = probe(out);
  assert.deepEqual([v.width, v.height], [360, 640], 'portrait, rotation baked in');
  assert.ok(!(v.side_data_list || []).some(d => d.rotation), 'no rotation flag left to apply twice');
  assert.equal(+v.nb_read_frames, 10);
  assert.ok(a, 'sound kept');
  // ffmpeg applies the input's rotation flag on decode: compare against that
  const inPx = firstFrame(clip, 90, 160), outPx = firstFrame(out, 360, 640);
  for (const [x, y] of [[5, 150], [20, 80], [70, 80], [45, 5]]) {
    const i = inPx(x, y), o = outPx(x * 4 + 2, y * 4 + 2);
    assert.ok(i.every((c, k) => Math.abs(c - o[k]) < 70), `(${x},${y}) input ${i} vs output ${o}`);
  }
  assert.deepEqual(errors, []);
  await page.close();
});

test('size list offers 720p and 8K; a still image can be made at 8K', { skip }, async () => {
  const { page, errors } = await appPage();
  const opts = await page.$$eval('#target option', os => os.map(o => o.value));
  assert.deepEqual(opts, ['7680', '3840', '2560', '1920', '1280', 'x2', 'x4']);
  assert.equal(await page.$eval('#target', s => s.value), '3840', '4K stays the default');
  const png = await page.evaluate(async () => {
    const c = new OffscreenCanvas(64, 36), x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 64, 36);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s);
  });
  const out = await runFile(page, { name: 'big.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }, '7680');
  assert.deepEqual([out.readUInt32BE(16), out.readUInt32BE(20)], [7680, 4320]);
  assert.deepEqual(errors, []);
  await page.close();
});
