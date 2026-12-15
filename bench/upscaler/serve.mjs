// Minimal static server for the upscaler bench and tests.
//   /            -> repository root (so /website/upscaler/... and /bench/... resolve)
//   /data/...    -> $BENCH_DATA (the prepared benchmark images)
// Also emulates the production routes the app relies on, so tests exercise the
// same URLs as vstudio.mabrigkorie.org: /upscaler/* is served from website/upscaler/.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.webp': 'image/webp',
  '.onnx': 'application/octet-stream',
};

export function startServer({ port = 0, dataDir = process.env.BENCH_DATA } = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    let file;
    if (p.startsWith('/data/') && dataDir) file = path.join(dataDir, p.slice(6));
    else if (p === '/upscaler') { res.writeHead(301, { Location: '/upscaler/' }); return res.end(); }
    else if (p.startsWith('/upscaler/')) file = path.join(ROOT, 'website', p);
    else if (p === '/icon.png') file = path.join(ROOT, 'website', 'icon.png');
    else file = path.join(ROOT, p);
    if (file.endsWith(path.sep) || (fs.existsSync(file) && fs.statSync(file).isDirectory()))
      file = path.join(file, 'index.html');
    if (!file.startsWith(ROOT) && !(dataDir && file.startsWith(path.resolve(dataDir)))) {
      res.writeHead(403); return res.end();
    }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        // cross-origin isolation, so onnxruntime-web can use WASM threads in the neural bench
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      });
      res.end(buf);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    resolve({ server, origin: `http://127.0.0.1:${server.address().port}` });
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { origin } = await startServer({ port: +(process.env.PORT || 8787) });
  console.log('serving', ROOT, 'at', origin);
}
