const SHELL_CACHE = 'rose-net-shell-v1';
const API_CACHE = 'rose-net-api-v2';
const shellAssets = ['/', '/manifest.webmanifest', '/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/background-nature.svg', '/background-rose.svg'];
const cacheableApi = /^\/api\/(services|inventory\/items|categories)(?:[/?]|$)/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(shellAssets)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('rose-net-') && ![SHELL_CACHE, API_CACHE].includes(key)).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (cacheName === API_CACHE) {
      return new Response(JSON.stringify({ error: 'داده آفلاین در دسترس نیست؛ اتصال شبکه را بررسی کنید.' }), {
        status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    if (request.mode === 'navigate') return (await cache.match('/')) || Response.error();
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (cacheableApi.test(url.pathname)) event.respondWith(networkFirst(request, API_CACHE));
    return;
  }
  event.respondWith(networkFirst(request, SHELL_CACHE));
});
