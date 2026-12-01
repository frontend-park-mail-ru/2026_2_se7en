/**
 * Service Worker приложения.
 *
 * Стратегии кэширования:
 * - навигация (index.html) - сеть, при офлайне — кэш;
 * - статические файлы приложения — кэш, при промахе сеть.
 *
 * Обновление приложения: поднять версию в имени кэша ниже - старый кэш
 * удалится при активации новой версии.
 */
const CACHE_PREFIX = 'svyaz-and-tochka-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;

/**
 * Установка новой версии Service Worker
 */
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

/**
 * Активация новой версии Service Worker
 */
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

/**
 * Маршрутизатор сетевых запросов.
 *
 * Данные API и пользовательские изображения загружаются напрямую.
 */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET' || request.cache === 'no-store') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigate(request));
    return;
  }

  if (/^\/(assets|design-assets|pictures)\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});

/**
 * Сеть с фолбэком на закэшированный index.html
 *
 * Успешный ответ страницы кладётся в кэш;
 * когда сеть недоступна, любой навигационный запрос получает этот index.html
 */
async function handleNavigate(request) {
  try {
    const response = await fetch(request);
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put('index.html', response.clone()).catch(() => undefined);
    }

    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);

    return (await cache.match('index.html')) || Response.error();
  }
}

/**
 * Мгновенный ответ из кэша, сеть - только при промахе
 */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) return cached;

  const response = await fetch(request);

  if (response.ok) {
    await cache.put(request, response.clone()).catch(() => undefined);
  }

  return response;
}
