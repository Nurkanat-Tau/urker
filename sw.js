// Офлайн: оболочка приложения хранится на телефоне. Запросы к Google (POST) не трогаем.
const CACHE = 'shoe-app-v1';
const FILES = ['./', 'index.html', 'styles.css?v=1', 'config.js?v=1', 'i18n.js?v=1', 'core.js?v=1', 'seller.js?v=1', 'owner.js?v=1',
  'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'fonts/golos-cyrillic.woff2', 'fonts/golos-cyrillic-ext.woff2', 'fonts/golos-latin.woff2', 'fonts/golos-latin-ext.woff2'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('shoe-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Сначала из памяти телефона (быстро и без интернета), в фоне — свежая версия.
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || (req.mode === 'navigate' ? c.match('index.html') : Response.error());
  }));
});
