const V = 'app-878e32f8', FILES = ['./', 'index.html', 'app.css', 'app.js', 'places.json', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'lib/maplibre-gl.css', 'lib/maplibre-gl.mjs', 'lib/maplibre-gl-worker.mjs', 'lib/basemaps.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('app-') && k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// Saved copy first, so a slow or blocked network never delays opening. New places are picked up in the background.
async function refresh(old) {
  const r = await fetch('places.json', { cache: 'no-store' }); if (!r.ok) return;
  const t = await r.clone().text(); if (t === old) return; const places = JSON.parse(t);
  await (await caches.open(V)).put('places.json', r); for (const c of await self.clients.matchAll()) c.postMessage({ places });
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.pack')) return;
  e.respondWith((async () => {
    const hit = await (await caches.open(V)).match(e.request, { ignoreSearch: true });
    if (hit && u.pathname.endsWith('places.json')) { const old = await hit.clone().text(); e.waitUntil(refresh(old).catch(() => {})); }
    return hit || fetch(e.request);
  })());
});
