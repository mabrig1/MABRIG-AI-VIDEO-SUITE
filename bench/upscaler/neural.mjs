// node bench/upscaler/neural.mjs  -> per-tile Real-ESRGAN timing in onnxruntime-web
// Needs $BENCH_DATA/onnx/*.onnx (export with export_onnx.py) and onnxruntime-web
// installed in $BENCH_DATA/ortweb (npm i onnxruntime-web).
import { createRequire } from 'node:module';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const D = process.env.BENCH_DATA || path.join(process.env.HOME, '.cache/mabrig-upscaler-bench');
const { server, origin } = await startServer({ dataDir: D });
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-webgpu-adapter=swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
await page.goto(`${origin}/bench/upscaler/neural.html`);
await page.waitForFunction(() => window.ready);
for (const model of ['realesrgan-x4plus-anime', 'realesrgan-x4plus'])
  for (const eps of [['webgpu'], ['wasm']]) {
    try { console.log(JSON.stringify(await page.evaluate(([m, e]) => window.neural(m, 288, e), [model, eps]))); }
    catch (e) { console.log(model, eps[0], 'failed:', e.message.split('\n')[0]); }
  }
await browser.close(); server.close();
