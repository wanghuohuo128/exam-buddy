/**
 * Service Worker —— 离线缓存（P0-11 / PRD 8）。
 * 策略：
 *  - 预缓存 App Shell（index.html / manifest / 图标）
 *  - 运行时：HTML 走 network-first（保证 hash 路由可回退到 index.html）
 *  - 静态资源走 stale-while-revalidate
 * 所有数据都在 IndexedDB，SW 不缓存任何业务数据。
 */

const VERSION = 'exam-buddy-v1';
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** 只处理同源 GET 请求，跨域与写操作直接放行 */
function shouldHandle(request) {
  if (request.method !== 'GET') {
    return false;
  }
  const url = new URL(request.url);
  return url.origin === self.location.origin;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!shouldHandle(request)) {
    return;
  }

  const accept = request.headers.get('accept') || '';
  const isNavigation = request.mode === 'navigate' || accept.includes('text/html');

  if (isNavigation) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});

/** HTML：网络优先，失败回退 index.html（保证离线可打开 hash 路由） */
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    const cache = await caches.open(RUNTIME_CACHE);
    cache.put(request, response.clone());
    return response;
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const cached = (await cache.match('./index.html')) || (await cache.match('./'));
    if (cached) {
      return cached;
    }
    const runtime = await caches.open(RUNTIME_CACHE);
    const fallback = await runtime.match(request);
    return fallback || new Response('', { status: 503, statusText: 'offline' });
  }
}

/** 静态资源：先返回缓存，同时后台更新 */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.status === 200 && response.type === 'basic') {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  return cached || (await network) || new Response('', { status: 504, statusText: 'offline' });
}

/** 允许页面主动触发更新 */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
