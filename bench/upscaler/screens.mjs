// Capture 1280x720 screenshots of this repo's own web pages as the "screens"
// ground truth (UI text, flat colour, thin lines: where Lanczos is weakest).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const D = process.env.BENCH_DATA || path.join(process.env.HOME, '.cache/mabrig-upscaler-bench');
const out = path.join(D, 'raw', 'screens');
fs.mkdirSync(out, { recursive: true });
const PAGES = ['website/index.html', 'website/upscaler/index.html', 'website/voice/index.html',
  'website/cast/index.html', 'website/socialrx/index.html', 'website/studio/index.html',
  'website/scriptlock/index.html', 'website/free-ai-video/index.html'];

const { server, origin } = await startServer();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
for (const p of PAGES) {
  if (!fs.existsSync(p)) continue;
  await page.goto(`${origin}/${p}`, { waitUntil: 'load' }).catch(() => {});
  await page.waitForTimeout(400);
  const name = p.split('/').slice(-2, -1)[0] || 'home';
  await page.screenshot({ path: path.join(out, `${name === 'website' ? 'home' : name}.png`) });
}
await browser.close();
server.close();
console.log('screens ->', out);
