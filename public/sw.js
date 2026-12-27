/* Оболочка из кэша сразу, сеть обновляет её в фоне. Без сети Mini App открывается из сохранённого HTML. */
const CACHE = 'worship-shell-v4'

/** В dev-режиме Vite модули /_nuxt/ не хешированы, кэшировать их нельзя. */
async function isDevShell() {
  try {
    const response = await fetch('/', { cache: 'no-cache' })
    if (!response.ok) return false
    const html = await response.text()
    return html.includes('/_nuxt/@vite/client')
  } catch {
    return false
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (!(await isDevShell())) await precacheShell()
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    if (await isDevShell()) {
      await Promise.all(keys.filter((key) => key.startsWith('worship-shell')).map((key) => caches.delete(key)))
      await self.registration.unregister()
      const windows = await self.clients.matchAll({ type: 'window' })
      for (const client of windows) client.navigate(client.url)
      return
    }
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

function isHashedAsset(url) {
  return url.pathname.startsWith('/_nuxt/') && !url.pathname.startsWith('/_nuxt/builds/')
}

function isBuildProbe(url) {
  return url.pathname.startsWith('/_nuxt/builds/')
}

function shellFingerprint(html) {
  const match = html.match(/\/_nuxt\/[^"'\\\s>]+/)
  return match ? match[0] : html.slice(0, 180)
}

async function putCache(request, response) {
  if (!response || !response.ok) return
  const cache = await caches.open(CACHE)
  await cache.put(request, response.clone())
}

async function putNavigation(response) {
  if (!response || !response.ok) return
  const cache = await caches.open(CACHE)
  await cache.put('/', response.clone())
}

async function fromCache(request) {
  const cache = await caches.open(CACHE)
  const exact = await cache.match(request)
  if (exact) return exact
  if (request.mode === 'navigate') return (await cache.match('/')) || null
  return null
}

async function precacheFromHtml(html) {
  const urls = new Set(['/'])
  const pattern = /(?:src|href)="(\/[^"]+)"/g
  let match = pattern.exec(html)
  while (match) {
    const path = match[1]
    if (path.startsWith('/api/') || path.startsWith('/_nuxt/builds/')) {
      match = pattern.exec(html)
      continue
    }
    urls.add(path)
    match = pattern.exec(html)
  }
  const cache = await caches.open(CACHE)
  await Promise.all([...urls].map(async (path) => {
    if (path === '/') return
    const cached = await cache.match(path)
    if (cached) return
    try {
      const response = await fetch(path)
      if (response.ok) await cache.put(path, response)
    } catch {
      // Офлайн или файл ещё не нужен для первого кадра.
    }
  }))
}

async function precacheShell() {
  try {
    const response = await fetch('/', { cache: 'no-cache' })
    if (!response.ok) return
    const html = await response.clone().text()
    await putNavigation(response)
    await precacheFromHtml(html)
  } catch {
    // Первый заход без сети: кэша ещё нет.
  }
}

async function refreshNavigation(request) {
  const fresh = await fetch(request)
  if (!fresh.ok) return fresh
  const cache = await caches.open(CACHE)
  const previous = await cache.match('/')
  const previousHtml = previous ? await previous.clone().text() : ''
  const nextHtml = await fresh.clone().text()
  await putCache(request, fresh)
  await putNavigation(fresh)
  await precacheFromHtml(nextHtml)
  if (previousHtml && shellFingerprint(previousHtml) !== shellFingerprint(nextHtml)) {
    const windows = await self.clients.matchAll({ type: 'window' })
    for (const client of windows) {
      client.postMessage({
        type: 'worship-shell-updated',
        build: shellFingerprint(nextHtml),
      })
    }
  }
  return fresh
}

self.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.type !== 'worship-cache-routes' || !Array.isArray(data.paths)) return
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await Promise.all(data.paths.map(async (path) => {
      if (typeof path !== 'string' || !path.startsWith('/')) return
      try {
        const response = await fetch(path, { cache: 'no-cache' })
        if (response.ok) await cache.put(path, response)
      } catch {
        // Оболочка для маршрута доберётся при следующем онлайн-заходе.
      }
    }))
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (!shouldHandle(request, url)) return

  event.respondWith((async () => {
    if (request.mode === 'navigate') {
      const cached = await fromCache(request)
      const refresh = refreshNavigation(request).catch(() => null)
      if (cached) {
        event.waitUntil(refresh)
        return cached
      }
      const fresh = await refresh
      if (fresh) return fresh
      throw new Error('shell unavailable')
    }

    if (isHashedAsset(url)) {
      const cached = await fromCache(request)
      if (cached) return cached
      try {
        const fresh = await fetch(request)
        await putCache(request, fresh)
        return fresh
      } catch (error) {
        const fallback = await fromCache(request)
        if (fallback) return fallback
        throw error
      }
    }

    if (isBuildProbe(url)) {
      try {
        const fresh = await fetch(request)
        await putCache(request, fresh)
        return fresh
      } catch (error) {
        const cached = await fromCache(request)
        if (cached) return cached
        throw error
      }
    }

    const cached = await fromCache(request)
    const network = fetch(request).then(async (response) => {
      await putCache(request, response)
      return response
    }).catch(() => null)
    if (cached) {
      event.waitUntil(network)
      return cached
    }
    const fresh = await network
    if (fresh) return fresh
    throw new Error('asset unavailable')
  })())
})
