import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { ensureOfflineCache, useOfflineMode } from '~/composables/useOfflineMode'
import { isBrowserOffline } from '~/utils/offline/network'
import { prefetchWorkspaceLibrary } from '~/utils/offline/prefetch'
import { preloadOfflineRoutes } from '~/utils/offline/routes'

function runBackgroundPrefetch() {
  if (isBrowserOffline()) return
  void preloadOfflineRoutes()
  if (useAuthStore().user && useWorkspaceStore().workspace) void prefetchWorkspaceLibrary()
}

function scheduleBackgroundPrefetch() {
  window.setTimeout(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(runBackgroundPrefetch, { timeout: 2500 })
    else window.setTimeout(runBackgroundPrefetch, 1200)
  }, 800)
}

export default defineNuxtPlugin((nuxtApp) => {
  const offline = useOfflineMode()
  offline.syncOfflineFlag()

  // Локальный кэш читаем сразу, но не держим первый кадр сетевой догрузкой библиотеки.
  void ensureOfflineCache()

  window.addEventListener('offline', offline.syncOfflineFlag)
  window.addEventListener('online', () => {
    offline.syncOfflineFlag()
    void preloadOfflineRoutes()
    void prefetchWorkspaceLibrary().then(offline.markNetworkOk)
  })

  const workspace = useWorkspaceStore()
  watch(
    () => workspace.workspace?.id,
    (id) => {
      if (id) scheduleBackgroundPrefetch()
    },
  )

  nuxtApp.hook('app:mounted', scheduleBackgroundPrefetch)
})
