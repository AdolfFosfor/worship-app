import { preloadRouteComponents } from '#app'

const OFFLINE_VIEW_ROUTES = [
  '/',
  '/songs',
  '/setlists',
  '/repertoire',
  '/members',
  '/account',
  '/account/settings',
  '/songs/00000000-0000-4000-8000-000000000000',
  '/setlists/00000000-0000-4000-8000-000000000000',
  '/repertoire/songs/00000000-0000-4000-8000-000000000000',
] as const

let warming: Promise<void> | null = null

/**
 * Экраны песни и сет-листа — отдельные чанки. Без прогрева офлайн-переход
 * не открывает уже сохранённую карточку.
 */
export function preloadOfflineRoutes() {
  if (!import.meta.client) return Promise.resolve()
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve()
  if (warming) return warming
  warming = preloadOfflineRoutesInner().finally(() => {
    warming = null
  })
  return warming
}

async function preloadOfflineRoutesInner() {
  for (const path of OFFLINE_VIEW_ROUTES) {
    try {
      await preloadRouteComponents(path)
    } catch {
      // Следующий онлайн-заход доберёт чанк.
    }
  }

  const controller = navigator.serviceWorker?.controller
  if (!controller) return
  controller.postMessage({
    type: 'worship-cache-routes',
    paths: [...OFFLINE_VIEW_ROUTES],
  })
}
