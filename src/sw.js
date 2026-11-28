// Stall Finder offline support. Pages, data and the map photo come fresh from the network when there is
// signal, and from this phone's saved copy when there isn't. Versioned app files never change, so they're
// served straight from the saved copy.
const VERSION = '__VERSION__';
const CACHE = `stall-finder-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('stall-finder-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.endsWith('/version.json')) return;
  const save = (res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; };
  if (url.pathname.includes('/a/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(save)));
    return;
  }
  e.respondWith(fetch(req).then(save).catch(() => caches.match(req, { ignoreSearch: true })
    .then((hit) => hit || (req.mode === 'navigate' ? homePage() : Response.error()))));
});
// A page that was never saved opens as the home page, pointed back at the app's own folder so its files load.
async function homePage() {
  const res = await caches.match(new URL('./', self.registration.scope).href);
  if (!res) return Response.error();
  const html = (await res.text()).replace('<head>', `<head><base href="${self.registration.scope}">`);
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
