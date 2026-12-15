// Офлайн: оболочка приложения хранится на телефоне. Запросы к Google (POST) не трогаем.
// Страница — сначала из сети (чтобы новая версия приходила сразу), без сети — из памяти.
// Файлы с меткой версии (?v=…) не меняются — их берём из памяти.
const VERSION = '2.2.2';
const CACHE = 'shoe-app-' + VERSION;
const FILES = ['./', 'index.html', 'styles.css?v=' + VERSION, 'config.js?v=' + VERSION, 'i18n.js?v=' + VERSION, 'core.js?v=' + VERSION,
  'seller.js?v=' + VERSION, 'owner.js?v=' + VERSION, 'manifest.webmanifest', 'icon.svg', 'icon-192.png',
  'fonts/golos-cyrillic.woff2', 'fonts/golos-cyrillic-ext.woff2', 'fonts/golos-latin.woff2', 'fonts/golos-latin-ext.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('shoe-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(CACHE);
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 4000); // плохая связь — не ждём, берём из памяти
        const r = await fetch(req, { signal: ctl.signal, cache: 'no-cache' });
        clearTimeout(timer);
        // в память кладём только сам экран приложения, а не любую страницу сайта (404.html и т. п.)
        const path = new URL(req.url).pathname.replace(/^.*\//, '');
        // и только той же версии, что файлы в памяти (старая страница из кэша сайта сломала бы работу без сети)
        if (r.ok && (path === '' || path === 'index.html') && /text\/html/.test(r.headers.get('content-type') || '')) {
          const copy = r.clone();
          r.clone().text().then(txt => { if (txt.indexOf('?v=' + VERSION) >= 0) return c.put('index.html', copy); }).catch(() => {});
        }
        return r;
      } catch (err) {
        return (await c.match('index.html')) || (await c.match('./')) || Response.error();
      }
    })());
    return;
  }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req);
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r.ok && (url.search.indexOf('v=') >= 0 || /\/fonts\/|\.(png|svg|webmanifest)$/.test(url.pathname))) c.put(req, r.clone());
      return r;
    } catch (err) { return Response.error(); }
  }));
});
