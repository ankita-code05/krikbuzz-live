// Offline support: the app shell and the last seen scorecard stay available.
const CACHE = 'krikbuzz-v1';
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const html = await (await fetch('/', { cache: 'reload' })).text();
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll(['/', '/manifest.webmanifest', '/icon.svg', ...assets]);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || request.headers.has('Authorization')) return;
  // Network first; fall back to the cache when offline.
  const key = url.pathname === '/api/matches/demo/balls' ? '/api/matches/demo/balls'
    : request.mode === 'navigate' ? '/' : request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(request);
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key, { ignoreVary: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
