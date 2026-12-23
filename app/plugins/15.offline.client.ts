import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import {
  ensureOfflineCache,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { prefetchWorkspaceLibrary } from '~/utils/offline/prefetch'

function scheduleBackgroundPrefetch() {
  const run = () => {
    const auth = useAuthStore()
    const workspace = useWorkspaceStore()
    if (!auth.user || !workspace.workspace) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    void prefetchWorkspaceLibrary()
  }

  const start = () => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => run(), { timeout: 2500 })
      return
    }
    window.setTimeout(run, 1200)
  }

  window.setTimeout(start, 800)
}

export default defineNuxtPlugin((nuxtApp) => {
  const offline = useOfflineMode()
  offline.syncOfflineFlag()

  // Локальный кэш читаем сразу, но не держим первый кадр сетевой догрузкой библиотеки.
  void ensureOfflineCache()

  const onOffline = () => {
    offline.syncOfflineFlag()
  }
  const onOnline = () => {
    offline.syncOfflineFlag()
    void prefetchWorkspaceLibrary().then(() => {
      offline.markNetworkOk()
    })
  }

  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)

  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
  }

  nuxtApp.hook('app:mounted', () => {
    scheduleBackgroundPrefetch()
  })
})
