import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { restoreTelegramSession, settleTelegramSession } from '~/utils/auth/restoreTelegramSession'
import { isBrowserOffline } from '~/utils/offline/network'
import { safeInternalPath } from '~/utils/safeInternalPath'

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const telegram = useTelegramApp()

  await auth.init()

  const isPublic = to.meta.public === true

  if (!auth.isAuthenticated && !isPublic) {
    // Сессия пропала в TMA — восстановить до редиректа на /login
    auth.restorePersistedSession()
    if (!auth.isAuthenticated && telegram.isTelegramEnvironment.value) {
      await restoreTelegramSession({ wait: true, remint: true })
    }
    if (!auth.isAuthenticated) {
      return navigateTo({ path: '/login', query: { redirect: to.fullPath } })
    }
  }

  if (!auth.isAuthenticated) return

  // Always reload membership when store is incomplete (workspace without member used to skip this)
  if (!workspace.hasWorkspace) {
    let failed = false
    await workspace.loadCurrent().catch(() => {
      failed = true
    })

    // Перед онбордингом дожидаемся фонового входа и перепроверяем команду.
    if (!workspace.hasWorkspace && !isPublic && !isBrowserOffline()) {
      await settleTelegramSession()
      if (failed && (telegram.isTelegramEnvironment.value || telegram.isMocked.value)) {
        await restoreTelegramSession({ wait: true, remint: true })
      }
      if (auth.isAuthenticated && !workspace.hasWorkspace) {
        await workspace.loadCurrent({ quiet: true }).catch(() => {})
      }
    }
  }

  if (!isPublic && to.path !== '/onboarding' && !workspace.hasWorkspace) return navigateTo('/onboarding')
  if (workspace.hasWorkspace && to.path === '/onboarding') return navigateTo('/')
  if (to.path === '/login') return navigateTo(safeInternalPath(to.query.redirect, '/'))
  if ((to.path === '/dev' || to.path.startsWith('/dev/')) && !hasDevMode(auth.user)) return navigateTo('/')
})
