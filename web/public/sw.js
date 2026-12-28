// Alltid den nyaste versionen när det finns internet, annars den senast hämtade.
const C = 'e32t-VERSION';
const FILES = ['./', 'app.js?v=VERSION', 'icon-180.png', 'icon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.indexOf('e32t-') === 0 && x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /embed\.js$|version\.json$/.test(u.pathname)) return;
  e.respondWith(new Promise((ok, no) => {
    let done = false;
    const saved = () => caches.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }).then((r) => { if (r && !done) { done = true; ok(r); } return r; });
    const t = setTimeout(saved, 3000);
    // GitHub låter webbläsaren spara sidan i tio minuter. Fråga alltid efter den nyaste, annars hjälper det inte att ladda om.
    (e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request)).then((r) => {
      clearTimeout(t);
      if (r.ok) { const copy = r.clone(); caches.open(C).then((c) => c.put(e.request, copy)); }
      if (!done) { done = true; ok(r); }
    }, (err) => { clearTimeout(t); saved().then((r) => { if (!r && !done) no(err); }); });
  }));
});
