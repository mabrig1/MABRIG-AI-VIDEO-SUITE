// node bench/upscaler/neural.mjs  -> per-tile Real-ESRGAN timing in onnxruntime-web
// Needs $BENCH_DATA/onnx/*.onnx (export with export_onnx.py) and onnxruntime-web
// installed in $BENCH_DATA/ortweb (npm i onnxruntime-web).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const D = process.env.BENCH_DATA || path.join(process.env.HOME, '.cache/mabrig-upscaler-bench');
const { server, origin } = await startServer({ dataDir: D });
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader'] });
async function fresh(){
  const p = await browser.newPage();
  p.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
  await p.goto(`${origin}/bench/upscaler/neural.html`);
  await p.waitForFunction(() => window.ready);
  return p;
}
let page = await fresh();
// wasm first: on SwiftShader the WebGPU backend can take tens of minutes per tile,
// so every attempt has a time limit and WebGPU is also tried on smaller tiles.
const limit = (ms, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`no result in ${ms / 1000} s`)), ms))]);
const results = [];
for (const model of ['realesrgan-x4plus-anime', 'realesrgan-x4plus'])
  for (const [ep, tile] of [['wasm', 288], ['webgpu', 64], ['webgpu', 288]]) {
    let r;
    try { r = await limit(300000, page.evaluate(([m, t, e]) => window.neural(m, t, [e]), [model, tile, ep])); }
    catch (e) {
      r = { model, tile, ep, failed: e.message.split('\n')[0] };
      await page.close().catch(() => {}); page = await fresh();   // a hung WebGPU run keeps the page busy
    }
    console.log(JSON.stringify(r)); results.push(r);
  }
const outDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'neural.json'), JSON.stringify(results, null, 1));
await browser.close(); server.close();
