// 640x360 -> 3840x2160 timing under SwiftShader (no GPU), the headline speed baseline.
//   node bench/upscaler/speed.mjs [--methods baseline,engine]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const methods = arg('methods', 'baseline,engine').split(',');
const extra = JSON.parse(arg('opts', '{}'));   // e.g. --opts '{"precision":"8bit"}' (engine only)

const { server, origin } = await startServer();
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(`${origin}/bench/upscaler/harness.html`);
await page.waitForFunction(() => window.benchReady);
const results = {};
for (const m of methods) for (const [label, opts] of [
  ['default (denoise + sharpen 0.55)', { denoise: true, sharpen: 0.55 }],
  ['plain (no denoise, no sharpen)', { denoise: false, sharpen: 0 }],
]) {
  const r = await page.evaluate(([m, o]) => window.bench.speed(m, 640, 360, 3840, 2160, o, 9), [m, { ...opts, ...extra }]);
  results[`${m} ${label}`] = r;
  console.log(m.padEnd(9), label.padEnd(34), `submit ${r.submitMs.toFixed(1)} ms | all passes done ${r.gpuMs.toFixed(1)} ms | + RGBA readback ${r.readMs.toFixed(1)} ms`);
}
const out = arg('out', '');
if (out) fs.mkdirSync(path.dirname(out), { recursive: true });
if (out) fs.writeFileSync(out, JSON.stringify({ renderer: await page.evaluate(() => window.bench.info()), results }, null, 2));
await browser.close();
server.close();
