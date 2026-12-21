/**
 * Service Worker приложения кэширует HTML-оболочку и публичную статику.
 * Файлы с хешем в имени читаются сначала из кэша. Для оболочки и файлов
 * без хеша сначала проверяется сеть; при сетевой ошибке используется сохранённая копия.
 * Чтобы сбросить кэш приложения, повысьте версию в CACHE_NAME.
 */
const CACHE_PREFIX = 'svyaz-and-tochka-cache-';
const CACHE_NAME = `${CACHE_PREFIX}v4`;
const STATIC_PATH = /^\/(?:assets|design-assets|pictures)\//;
const HASHED_ASSET = /^\/assets\/(?:[\w-]+\/)*[^/]+-[\w-]{8}\.[\w]+$/;
const APP_ROUTE = /^\/(?:$|index\.html$|(?:chats|login|register|contacts|users|profile)(?:\/|$))/;

/** Устанавливает новую версию без ожидания закрытия уже открытых вкладок. */
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

/** Удаляет прежние кэши этого приложения и берёт открытые страницы под управление. */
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
 * Обрабатывает только GET-запросы к страницам приложения и публичной статике своего источника.
 * Запросы к API и приватным вложениям, равно как Range-запросы и запросы с режимом
 * no-store, не перехватываются.
 */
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

/**
 * Сохраняет только ответы 200 без перенаправления и без Cache-Control: private или no-store.
 * Для оболочки дополнительно проверяет, что ответ содержит HTML.
 *
 * @param {Request} request Исходный запрос браузера.
 * @param {boolean} immutable Для файла с хешем ищет копию до запроса в сеть;
 *   иначе проверяет сеть и обращается к кэшу только при сетевой ошибке.
 * @param {Request|string} [key=request] Ключ кэша; у страниц приложения он общий: /index.html.
 * @returns {Promise<Response>} Ответ сети или кэша; при недоступности обоих возвращает сетевую ошибку.
 */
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
