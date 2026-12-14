// Run the in-browser methods over the prepared sets and write SR PNGs + timings.
//   node bench/upscaler/run_browser.mjs --methods baseline-default,drawImage --sets set5,set14 [--limit N]
// Output: $BENCH_DATA/out/<method>/<set>/x<scale>/<name>.png and timing.jsonl
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const D = process.env.BENCH_DATA || path.join(process.env.HOME, '.cache/mabrig-upscaler-bench');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };

// Product defaults: denoise on, sharpening 0.55, anti-ringing 0.85.
const DEFAULT = { denoise: true, sharpen: 0.55 };
const PLAIN = { denoise: false, sharpen: 0 };
export const METHODS = {
  'drawImage':       ['drawImage', {}],
  'drawImage-high':  ['drawImageHigh', {}],
  'before-default':  ['baseline', DEFAULT],
  'before-plain':    ['baseline', PLAIN],
  'after-default':   ['engine', DEFAULT],
  'after-plain':     ['engine', PLAIN],
};

const methods = arg('methods', Object.keys(METHODS).join(',')).split(',');
const sets = arg('sets', 'set5,set14,bsd100,urban100,div2k,gif_dither,gif_nodither,jpeg_q20,screens').split(',');
const scales = arg('scales', '2,4').split(',').map(Number);
const limit = +arg('limit', 0);

const { server, origin } = await startServer({ dataDir: D });
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`${origin}/bench/upscaler/harness.html`);
await page.waitForFunction(() => window.benchReady);
const info = await page.evaluate(() => window.bench.info());
fs.mkdirSync(path.join(D, 'out'), { recursive: true });
fs.writeFileSync(path.join(D, 'out', 'browser-info.json'), JSON.stringify(info, null, 2));
console.log(info.renderer);

const { imageSize } = await import('./pngsize.mjs');
for (const m of methods) {
  // Ad-hoc variants: --methods my-variant --opts '{"antiRing":1}' runs the current engine
  // with those options on top of the product defaults.
  const [impl, opts] = METHODS[m] || ['engine', { ...DEFAULT, ...JSON.parse(arg('opts', '{}')) }];
  for (const set of sets) for (const s of scales) {
    const lrDir = path.join(D, 'prepared', set, `x${s}`, 'lr');
    if (!fs.existsSync(lrDir)) continue;
    let names = fs.readdirSync(lrDir).filter((f) => f.endsWith('.png')).sort();
    if (limit) names = names.slice(0, limit);
    const outDir = path.join(D, 'out', m, set, `x${s}`);
    fs.mkdirSync(outDir, { recursive: true });
    const tl = fs.createWriteStream(path.join(outDir, 'timing.jsonl'));
    const t0 = Date.now();
    for (const n of names) {
      const { w, h } = imageSize(path.join(D, 'prepared', set, `x${s}`, 'hr', n));
      const r = await page.evaluate(([impl, url, w, h, opts]) => window.bench.run(impl, url, w, h, opts),
        [impl, `/data/prepared/${set}/x${s}/lr/${n}`, w, h, opts]);
      fs.writeFileSync(path.join(outDir, n), Buffer.from(r.png, 'base64'));
      tl.write(JSON.stringify({ name: n, ms: r.totalMs, submitMs: r.submitMs, stats: r.stats }) + '\n');
    }
    tl.end();
    console.log(`${m} ${set} x${s}: ${names.length} images in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}
await browser.close();
server.close();
