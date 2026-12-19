const key = 'mw-hack-23'
const base = [
  './',
  './index.html',
  './leaflet.css',
  './style.css?v=23',
  './app.js?v=23',
  './font.woff2',
  './logo.svg',
  './films/emu.webp',
  './films/rails.webp',
  './films/coast.webp',
  './manifest.webmanifest'
]
self.oninstall = e =>
  e.waitUntil(
    caches.open(key).then(c => c.addAll(base)).then(() => self.skipWaiting())
  )
self.onactivate = e =>
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== key).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
self.onfetch = e => {
  const url = new URL(e.request.url)
  if (
    e.request.method !== 'GET' ||
    !e.request.url.startsWith(self.registration.scope) ||
    url.pathname.startsWith('/api/') || url.pathname.startsWith('/track3/')
  ) return
  e.respondWith(
    (async () => {
      const c = await caches.open(key)
      const stored = await c.match(e.request, { ignoreSearch: true })
      const scene = url.pathname.endsWith('.webp')
      if (scene && stored) return stored
      try {
        const res = await fetch(e.request)
        if (scene && res.ok && res.headers.get('Content-Type')?.startsWith('image/')) {
          await c.put(e.request, res.clone()).catch(() => {})
        }
        return res
      } catch {
        return stored || (e.request.mode === 'navigate' ? await c.match('./') : Response.error())
      }
    })()
  )
}
