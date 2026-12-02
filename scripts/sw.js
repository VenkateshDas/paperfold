/* global self, caches, fetch, URL, Request */
const version = 'BUILD_VERSION'
const paths = ['BUILD_ASSETS']
const scope = self.registration.scope
const prefix = 'paperfold:' + scope + ':'
const cacheKey = prefix + version
const assets = paths.map(path => new URL(path, scope).href)
const index = new URL('index.html', scope).href

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheKey)
    // Limit parallel requests without exposing readiness until every asset is present.
    for (let start = 0; start < assets.length; start += 24) {
      await cache.addAll(assets.slice(start, start + 24).map(url => new Request(url, { cache: 'reload', credentials: 'same-origin' })))
    }
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheKey) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  if (!['verify-offline', 'repair-offline'].includes(event.data) || !event.ports[0]) return
  event.waitUntil((async () => {
    const cache = await caches.open(cacheKey)
    try {
      let cached = new Set((await cache.keys()).map(request => request.url))
      if (event.data === 'repair-offline') {
        const missing = assets.filter(url => !cached.has(url))
        for (let start = 0; start < missing.length; start += 24) {
          await cache.addAll(missing.slice(start, start + 24))
        }
        cached = new Set((await cache.keys()).map(request => request.url))
      }
      event.ports[0].postMessage(assets.every(url => cached.has(url)))
    } catch {
      event.ports[0].postMessage(false)
    }
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  const root = request.mode === 'navigate' && (url.href === scope || url.href === index)
  if (!root && !assets.includes(url.href)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheKey)
    return await cache.match(root ? index : request) || fetch(request)
  })())
})
