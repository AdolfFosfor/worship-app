import { isStaleAuthSessionMessage } from '~~/shared/auth/sessionErrors'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { useInviteShare } from '~/composables/useInviteShare'
import { readDevSessionEmail, rememberDevSessionEmail } from '~/utils/devSessionEmail'
import { DEV_MOCK_USER } from '~/utils/telegram/devMock'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'

export default defineNuxtPlugin(async () => {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const telegram = useTelegramApp()
  const inviteShare = useInviteShare()
  const config = useRuntimeConfig()

  inviteShare.capturePendingInviteFromStartParam()

  await auth.init()

  const { syncLocaleFromTelegram } = useAppLocale()

  async function tryTelegramSignIn(): Promise<boolean> {
    if (!telegram.isTelegramEnvironment.value) return false
    const initDataRaw = telegram.getInitDataRaw()
    if (!initDataRaw) return false
    try {
      await auth.signInWithTelegram(initDataRaw)
      syncLocaleFromTelegram()
      return true
    } catch {
      return false
    }
  }

  async function trySavedDevSession(): Promise<boolean> {
    if (!config.public.allowTelegramDevMock) return false
    if (telegram.isTelegramEnvironment.value) return false
    if (import.meta.dev === false && process.env.NODE_ENV === 'production') return false
    const email = readDevSessionEmail()
    if (!email) return false
    try {
      await auth.signInWithDevSession(email)
      rememberDevSessionEmail(email)
      return true
    } catch {
      return false
    }
  }

  function isBrowserMockUser(): boolean {
    return (
      !telegram.isTelegramEnvironment.value
      && auth.user?.telegramId === DEV_MOCK_USER.id
    )
  }

  /** Local JWT can outlive deleted Auth session_id — remint or drop. */
  async function recoverStaleLocalSession(): Promise<void> {
    if (!auth.isAuthenticated || !auth.session?.access_token) return
    const supabase = getSupabaseBrowserClient()
    const { error } = await supabase.auth.getUser()
    if (!error) return
    if (!isStaleAuthSessionMessage(error.message)) return

    if (telegram.isTelegramEnvironment.value) {
      const ok = await tryTelegramSignIn()
      if (ok) return
    } else {
      const ok = await trySavedDevSession()
      if (ok) return
    }

    try {
      await auth.signOut()
    } catch {
      // ignore
    }
  }

  // Real TMA: always refresh from initData.
  // Browser: never auto-login as mock TG user (id 10001 → empty onboarding).
  // Prefer saved Dev Login email instead.
  if (telegram.isTelegramEnvironment.value && telegram.getInitDataRaw()) {
    await tryTelegramSignIn()
  } else if (!auth.isAuthenticated || isBrowserMockUser()) {
    const restored = await trySavedDevSession()
    if (!restored && isBrowserMockUser()) {
      // Drop useless mock session so /login (Dev Login) is reachable
      try {
        await auth.signOut()
      } catch {
        // ignore
      }
    }
  } else {
    await recoverStaleLocalSession()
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
    const current = useRouter().currentRoute.value.path
    if (current === path || current === `/invite/${code}`) return
    await navigateTo(path)
  }

  await openPendingInvite()

  let recovering = false
  watch(
    () => auth.isAuthenticated,
    async (ok, wasOk) => {
      if (ok) {
        await workspace.loadCurrent()
        await openPendingInvite()
        return
      }

      workspace.clear()

      // Сессия пропала (refresh fail / storage) — тихо восстановить до /login
      if (wasOk && !recovering) {
        recovering = true
        try {
          const restored = telegram.isTelegramEnvironment.value
            ? await tryTelegramSignIn()
            : await trySavedDevSession()
          if (restored) {
            await workspace.loadCurrent()
            await openPendingInvite()
            return
          }
        } finally {
          recovering = false
        }
      }
    },
  )
})