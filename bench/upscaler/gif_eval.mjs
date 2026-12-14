// node bench/upscaler/gif_eval.mjs
// Builds two test GIFs with ffmpeg from a DIV2K photo (a slow pan, 24 frames,
// 320x180, ffmpeg palettegen + default sierra2_4a dither) and from a UI
// screenshot (a scroll), then runs gif_eval.html on each at 4x (1280x720 and 1280x540).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const D = process.env.BENCH_DATA || path.join(process.env.HOME, '.cache/mabrig-upscaler-bench');
const out = path.join(D, 'gif');
fs.mkdirSync(out, { recursive: true });

const clips = {
  photo_pan: [path.join(D, 'raw/div2k/DIV2K_valid_HR/0812.png'), 'crop=1280:720:x=40*n:y=200,scale=320:180:flags=bicubic'],
  ui_scroll: [path.join(D, 'raw/screens/home.png'), 'crop=1280:540:x=0:y=7*n,scale=320:135:flags=bicubic'],
};
for (const [name, [src, vf]] of Object.entries(clips)) {
  // the looped still must end (-t): palettegen waits for the end of its input
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', '12', '-t', '2', '-i', src, '-vf',
    `${vf},split[a][b];[a]palettegen[p];[b][p]paletteuse`, path.join(out, name + '.gif')]);
}
const { server, origin } = await startServer({ dataDir: D });
const browser = await chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e));
await page.goto(`${origin}/bench/upscaler/gif_eval.html`);
await page.waitForFunction(() => window.ready);
const all = {};
for (const [name, dims] of [['photo_pan', [1280, 720]], ['ui_scroll', [1280, 540]]]) {
  all[name] = await page.evaluate(([u, w, h]) => window.gifEval(u, w, h), [`/data/gif/${name}.gif`, ...dims]);
  console.log(name, JSON.stringify(all[name], null, 1));
}
fs.mkdirSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'results'), { recursive: true });
fs.writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'results', 'gif_eval.json'), JSON.stringify(all, null, 1));
await browser.close(); server.close();
