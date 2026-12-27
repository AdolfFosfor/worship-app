import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { useInviteShare } from '~/composables/useInviteShare'
import {
  isBrowserMockUser,
  restoreTelegramSession,
  savedSessionMatchesTelegram,
  trySavedDevSession,
} from '~/utils/auth/restoreTelegramSession'
import { persistLaunchParamsInUrl, prepareTelegramLaunchParams } from '~/utils/telegram/launchParamsCache'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { isFkidwayDevAccount } from '~/utils/devAccount'
import { isBrowserOffline } from '~/utils/offline/network'
import { safeInternalPath } from '~/utils/safeInternalPath'

export default defineNuxtPlugin(async (nuxtApp) => {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const telegram = useTelegramApp()
  const inviteShare = useInviteShare()
  const router = useRouter()
  const config = useRuntimeConfig()
  const { syncLocaleFromTelegram } = useAppLocale()

  inviteShare.capturePendingInviteFromStartParam()

  await auth.init()
  prepareTelegramLaunchParams()

  const canMint = () => telegram.isTelegramEnvironment.value || telegram.isMocked.value

  // Real TMA: always refresh from initData.
  // Browser: never auto-login as mock TG user (id 10001 → empty onboarding).
  // Prefer saved Dev Login email instead.
  if (telegram.isTelegramEnvironment.value) {
    // Уже сохранённый вход не ждёт повторный mint: Mini App открывается из кэша.
    if (savedSessionMatchesTelegram() || (auth.isAuthenticated && isBrowserOffline())) {
      void restoreTelegramSession({ remint: true })
    } else {
      await restoreTelegramSession({ wait: true, remint: true })
    }
  } else if (config.public.allowTelegramDevMock && telegram.isMocked.value) {
    // Browser mock: owner by default, fkidway via `?devAccount=fkidway`.
    const restored = await restoreTelegramSession({ wait: true, remint: true })
    if (!restored && !isFkidwayDevAccount()) await trySavedDevSession()
  } else if (!auth.isAuthenticated || isBrowserMockUser()) {
    if (!(await trySavedDevSession()) && isBrowserMockUser()) {
      await auth.signOut().catch(() => {})
    }
  } else {
    await restoreTelegramSession()
  }

  syncLocaleFromTelegram()

  async function openPendingInvite() {
    if (!auth.isAuthenticated) return
    const code = inviteShare.takePendingInvite()
    if (!code) return
    const path = `/invite/${encodeURIComponent(code)}`
    const current = router.currentRoute.value.path
    if (current === path || current === `/invite/${code}`) return
    await navigateTo(path)
  }

  async function leaveLoginIfRestored() {
    const route = router.currentRoute.value
    if (!auth.isAuthenticated || route.path !== '/login') return
    await navigateTo(safeInternalPath(route.query.redirect, '/'))
  }

  async function enterApp() {
    await workspace.loadCurrent()
    await openPendingInvite()
    await leaveLoginIfRestored()
  }

  if (auth.isAuthenticated) {
    // ignore; pages show error states
    await workspace.loadCurrent().catch(() => {})
  }
  await openPendingInvite()

  let recovering = false
  let resumeTimer: ReturnType<typeof setTimeout> | undefined

  async function recoverAfterResume() {
    if (document.visibilityState === 'hidden') return
    prepareTelegramLaunchParams()
    persistLaunchParamsInUrl()

    try {
      await getSupabaseBrowserClient().auth.getSession()
    } catch {
      // refresh мог не успеть — ниже remint
    }

    const restored = canMint()
      ? await restoreTelegramSession({ wait: true })
      : auth.isAuthenticated || (await trySavedDevSession())

    if (restored || auth.isAuthenticated) {
      await workspace.loadCurrent().catch(() => {})
      await openPendingInvite()
      await leaveLoginIfRestored()
    }
  }

  function scheduleResumeRecovery() {
    clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      void nuxtApp.runWithContext(recoverAfterResume)
    }, 40)
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleResumeRecovery()
  })
  for (const event of ['pageshow', 'focus', 'online']) {
    window.addEventListener(event, scheduleResumeRecovery)
  }

  // Смена аккаунта без выхода: перечитать команду нового пользователя.
  watch(
    () => auth.user?.id,
    (next, prev) => {
      if (!next || !prev || next === prev) return
      void nuxtApp.runWithContext(() => workspace.loadCurrent({ quiet: true }).catch(() => {}))
    },
  )

  // Команда догрузилась позже — уходим с экрана создания команды.
  watch(
    () => workspace.hasWorkspace,
    (has) => {
      if (has && router.currentRoute.value.path === '/onboarding') {
        void nuxtApp.runWithContext(() => navigateTo('/'))
      }
    },
  )

  watch(
    () => auth.isAuthenticated,
    async (ok, wasOk) => {
      if (ok) {
        await enterApp()
        return
      }

      workspace.clear()

      // Офлайн сессию не сбрасываем: иначе локальный просмотр уйдёт на /login.
      if (!wasOk || isBrowserOffline() || recovering) return

      // Сессия пропала (refresh fail / storage) — тихо восстановить до /login
      recovering = true
      try {
        const restored = canMint()
          ? await restoreTelegramSession({ wait: true, remint: true })
          : await trySavedDevSession()
        if (restored) await enterApp()
      } finally {
        recovering = false
      }
    },
  )
})
