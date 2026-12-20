const CACHE_PREFIX = 'svyaz-and-tochka-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v4`;
const STATIC_PATH = /^\/(?:assets|design-assets|pictures)\//;
const HASHED_ASSET = /^\/assets\/(?:[\w-]+\/)*[^/]+-[\w-]{8}\.[\w]+$/;
const APP_ROUTE = /^\/(?:$|index\.html$|(?:chats|login|register|contacts|users|profile)(?:\/|$))/;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.cache === 'no-store' || request.headers.has('range'))
    return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;

  if (request.mode === 'navigate' && APP_ROUTE.test(pathname)) {
    event.respondWith(loadAsset(request, false, '/index.html'));
  } else if (STATIC_PATH.test(pathname)) {
    event.respondWith(loadAsset(request, HASHED_ASSET.test(pathname)));
  }
});

async function loadAsset(request, immutable, key = request) {
  const cache = await caches.open(CACHE_NAME);
  if (immutable) {
    const cached = await cache.match(key);
    if (cached) return cached;
  }
  try {
    const response = await fetch(request, immutable ? undefined : { cache: 'no-cache' });
    const isShell = key === '/index.html';
    if (
      response.status === 200 &&
      !response.redirected &&
      !/\b(?:private|no-store)\b/i.test(response.headers.get('cache-control') ?? '') &&
      (!isShell || response.headers.get('content-type')?.includes('text/html'))
    ) {
      await cache.put(key, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    return (await cache.match(key)) ?? Response.error();
  }
}
