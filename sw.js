/* Service worker : coquille de l'appli en cache (dÃ©marrage instantanÃ©) + donnÃ©es rÃ©seau d'abord */
const VERSION = 'cafj-v4';
const SHELL = ['./', 'index.html', 'assets/style.css', 'assets/app.js', 'assets/logo_bdf.png', 'assets/logo_hdf.png', 'assets/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const api = url.pathname.includes('/api/');
  if (api) {
    // donnÃ©es : rÃ©seau d'abord, dernier rÃ©sultat connu hors ligne
    e.respondWith(fetch(req).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req)));
  } else {
    // coquille : cache d'abord, mise Ã  jour en arriÃ¨re-plan
    e.respondWith(caches.match(req).then((hit) => {
      const net = fetch(req).then((r) => {
        if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
        return r;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});
