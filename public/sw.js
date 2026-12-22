/* Оболочка приложения: онлайн всегда сеть, офлайн — последний удачный ответ. */
const CACHE = 'worship-shell-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

function shouldHandle(request, url) {
  if (request.method !== 'GET') return false
  if (url.origin !== self.location.origin) return false
  if (url.pathname === '/sw.js') return false
  if (url.pathname.startsWith('/api/')) return false
  return true
}

async function putCache(request, response) {
  if (!response || !response.ok) return
  const cache = await caches.open(CACHE)
  await cache.put(request, response.clone())
  if (request.mode === 'navigate') {
    await cache.put('/', response.clone())
  }
}

async function fromCache(request) {
  const cache = await caches.open(CACHE)
  const exact = await cache.match(request)
  if (exact) return exact
  if (request.mode === 'navigate') {
    return (await cache.match('/')) || null
  }
  return null
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (!shouldHandle(request, url)) return

  event.respondWith((async () => {
    try {
      const response = await fetch(request)
      await putCache(request, response)
      return response
    } catch (error) {
      const cached = await fromCache(request)
      if (cached) return cached
      throw error
    }
  })())
})
