/* Service worker for /upscaler/ — scoped to this sub-app only, so it never
   interferes with the site-wide /sw.js that serves the Mabrig Voice app.
   The upscaler does all its work locally, so the whole app is cached and it
   keeps running with no connection at all. */
const CACHE = 'mabrig-upscaler-v4';
const SHELL = [
  '/upscaler/',
  '/upscaler/index.html',
  '/upscaler/gifenc.js',
  '/upscaler/engine.js',
  '/upscaler/jobs.js',
  '/upscaler/worker.js',
  '/upscaler/mediabunny.js',
  '/upscaler/manifest.webmanifest',
  '/upscaler/icon-192.png',
  '/upscaler/icon-512.png',
  '/upscaler/icon-maskable-512.png',
  '/icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      // add individually: one 404 must not fail the whole install
      .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache first so the app opens instantly, then refresh in the background.
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => hit);
      return hit || net;
    }),
  );
});
