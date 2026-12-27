import { preloadRouteComponents } from '#app'
import { isBrowserOffline } from '~/utils/offline/network'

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
  if (isBrowserOffline()) return Promise.resolve()
  warming ??= preloadOfflineRoutesInner().finally(() => {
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

  navigator.serviceWorker?.controller?.postMessage({
    type: 'worship-cache-routes',
    paths: [...OFFLINE_VIEW_ROUTES],
  })
}
