import { watch } from 'vue'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import {
  ensureOfflineCache,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { prefetchWorkspaceLibrary } from '~/utils/offline/prefetch'
import { preloadOfflineRoutes } from '~/utils/offline/routes'

function scheduleBackgroundPrefetch() {
  const run = () => {
    const auth = useAuthStore()
    const workspace = useWorkspaceStore()
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    void preloadOfflineRoutes()
    if (!auth.user || !workspace.workspace) return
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
    void preloadOfflineRoutes()
    void prefetchWorkspaceLibrary().then(() => {
      offline.markNetworkOk()
    })
  }

  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)

  const workspace = useWorkspaceStore()
  watch(
    () => workspace.workspace?.id,
    (id) => {
      if (!id) return
      scheduleBackgroundPrefetch()
    },
  )

  nuxtApp.hook('app:mounted', () => {
    scheduleBackgroundPrefetch()
  })
})
