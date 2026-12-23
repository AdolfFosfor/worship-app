import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { useInviteShare } from '~/composables/useInviteShare'
import {
  isBrowserMockUser,
  restoreTelegramSession,
  trySavedDevSession,
} from '~/utils/auth/restoreTelegramSession'
import { persistLaunchParamsInUrl, prepareTelegramLaunchParams } from '~/utils/telegram/launchParamsCache'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { isFkidwayDevAccount } from '~/utils/devAccount'

export default defineNuxtPlugin(async (nuxtApp) => {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const telegram = useTelegramApp()
  const inviteShare = useInviteShare()
  const router = useRouter()
  const config = useRuntimeConfig()

  inviteShare.capturePendingInviteFromStartParam()

  await auth.init()

  const { syncLocaleFromTelegram } = useAppLocale()

  prepareTelegramLaunchParams()

  // Real TMA: always refresh from initData.
  // Browser: never auto-login as mock TG user (id 10001 → empty onboarding).
  // Prefer saved Dev Login email instead.
  if (telegram.isTelegramEnvironment.value) {
    // Уже сохранённый вход не ждёт повторный mint: Mini App открывается из кэша.
    if (auth.isAuthenticated) {
      void restoreTelegramSession({ wait: false, remint: true })
    } else {
      await restoreTelegramSession({ wait: true, remint: true })
    }
    syncLocaleFromTelegram()
  } else if (Boolean(config.public.allowTelegramDevMock) && telegram.isMocked.value) {
    // Browser mock: owner by default, fkidway via `?devAccount=fkidway`.
    const restored = await restoreTelegramSession({ wait: true, remint: true })
    if (!restored && !isFkidwayDevAccount()) {
      await trySavedDevSession()
    }
    if (!auth.isAuthenticated && isBrowserMockUser()) {
      try {
        await auth.signOut()
      } catch {
        // ignore
      }
    }
  } else if (!auth.isAuthenticated || isBrowserMockUser()) {
    const restored = await trySavedDevSession()
    if (!restored && isBrowserMockUser()) {
      try {
        await auth.signOut()
      } catch {
        // ignore
      }
    }
  } else {
    await restoreTelegramSession({ wait: false, remint: false })
  }

  syncLocaleFromTelegram()

  if (auth.isAuthenticated) {
    try {
      await workspace.loadCurrent()
    } catch {
      // ignore; pages show error states
    }
  }

  async function openPendingInvite() {
    if (!auth.isAuthenticated) return
    const code = inviteShare.takePendingInvite()
    if (!code) return
    const path = `/invite/${encodeURIComponent(code)}`
    const current = router.currentRoute.value.path
    if (current === path || current === `/invite/${code}`) return
    await navigateTo(path)
  }

  await openPendingInvite()

  let recovering = false
  let resumeTimer: ReturnType<typeof setTimeout> | null = null

  async function leaveLoginIfRestored() {
    if (!auth.isAuthenticated) return
    if (router.currentRoute.value.path !== '/login') return
    const redirect = router.currentRoute.value.query.redirect
    await navigateTo(typeof redirect === 'string' && redirect.startsWith('/') ? redirect : '/')
  }

  async function recoverAfterResume() {
    if (!import.meta.client) return
    if (document.visibilityState === 'hidden') return
    prepareTelegramLaunchParams()
    persistLaunchParamsInUrl()

    try {
      const supabase = getSupabaseBrowserClient()
      await supabase.auth.getSession()
    } catch {
      // refresh мог не успеть — ниже remint
    }

    const restored = telegram.isTelegramEnvironment.value || telegram.isMocked.value
      ? await restoreTelegramSession({ wait: true, remint: false })
      : auth.isAuthenticated || await trySavedDevSession()

    if (restored || auth.isAuthenticated) {
      try {
        await workspace.loadCurrent()
      } catch {
        // ignore
      }
      await openPendingInvite()
      await leaveLoginIfRestored()
    }
  }

  function scheduleResumeRecovery() {
    if (resumeTimer) clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      resumeTimer = null
      void nuxtApp.runWithContext(() => recoverAfterResume())
    }, 40)
  }

  if (import.meta.client) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') scheduleResumeRecovery()
    })
    window.addEventListener('pageshow', scheduleResumeRecovery)
    window.addEventListener('focus', scheduleResumeRecovery)
    window.addEventListener('online', scheduleResumeRecovery)
  }

  watch(
    () => auth.isAuthenticated,
    async (ok, wasOk) => {
      if (ok) {
        await workspace.loadCurrent()
        await openPendingInvite()
        await leaveLoginIfRestored()
        return
      }

      workspace.clear()

      // Офлайн сессию не сбрасываем: иначе локальный просмотр уйдёт на /login.
      if (wasOk && import.meta.client && navigator.onLine === false) return

      // Сессия пропала (refresh fail / storage) — тихо восстановить до /login
      if (wasOk && !recovering) {
        recovering = true
        try {
          const restored = telegram.isTelegramEnvironment.value || telegram.isMocked.value
            ? await restoreTelegramSession({ wait: true, remint: true })
            : await trySavedDevSession()
          if (restored) {
            await workspace.loadCurrent()
            await openPendingInvite()
            await leaveLoginIfRestored()
            return
          }
        } finally {
          recovering = false
        }
      }
    },
  )
})
