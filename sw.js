// Работа без интернета: все файлы планера лежат в кэше. Запросы к GitHub сюда не попадают.
const VERSION = '7065ce1ee721';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/agent.js', 'js/app.js', 'js/calendar.js', 'js/climb.js', 'js/db.js', 'js/extras.js', 'js/finance.js', 'js/hero.js', 'js/layout.js', 'js/model.js', 'js/money.js', 'js/parse.js', 'js/photos.js', 'js/ramazan.js', 'js/sync.js', 'js/theme.js',
  'fonts/PTSans-Regular.woff', 'fonts/PTSans-Bold.woff', 'fonts/PTSansNarrow-Bold.woff',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const CACHE = `my2027-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('my2027-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(e.request); } catch (err) {
      if (e.request.mode === 'navigate') return c.match('index.html');
      throw err;
    }
  }));
});
