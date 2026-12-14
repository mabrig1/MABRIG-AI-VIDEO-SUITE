// Service worker for vstudio.mabrigkorie.org: makes the Mabrig Voice phone app installable
// and opens instantly offline. AI calls (Hugging Face) and downloads (GitHub) are never cached.
const CACHE = 'mabrig-voice-v2';
const SHELL = [
  '/voice/', '/voice/app.js', '/voice/voice_text.js', '/voice/manifest.webmanifest',
  '/voice/icon-192.png', '/voice/icon-512.png', '/voice/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // HF, GitHub: straight to network
  if (url.pathname.startsWith('/studio/')) return; // studio modules must never receive an offline voice HTML fallback
  if (url.pathname.startsWith('/upscaler/')) return; // ditto: /upscaler/ has its own scoped worker
  // Network first (always fresh when online), cache as offline fallback.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && (url.pathname.startsWith('/voice/') || url.pathname === '/')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('/voice/'))),
  );
});
