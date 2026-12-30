// Keeps the whole app on the device so it opens without internet.
const C = 'billbook-44c8b6faff', FILES = ['./', 'app.js', 'app.css', 'config.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', ...["mukta-latin-400-normal.woff2","mukta-devanagari-400-normal.woff2","mukta-latin-600-normal.woff2","mukta-devanagari-600-normal.woff2","mukta-latin-700-normal.woff2","mukta-devanagari-700-normal.woff2"]]
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('billbook-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return
  const u = new URL(e.request.url)
  if (u.hostname === 'cdn.shopify.com') return e.respondWith(caches.open('photos').then(async c => {
    const old = await c.match(e.request.url, { ignoreVary: true }); if (old && e.request.mode === 'cors') return old
    const r = await fetch(e.request); if (r.ok && r.type === 'cors') c.put(e.request.url, r.clone()).catch(() => {})
    return r
  }))
  if (u.origin !== location.origin) return
  e.respondWith(caches.open(C).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)))
})
