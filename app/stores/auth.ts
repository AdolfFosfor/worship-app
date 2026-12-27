import { appT } from '~/utils/errors'
import { defineStore } from 'pinia'
import type { Session, User } from '@supabase/supabase-js'
import { isSyntheticTelegramEmail, type AuthUser as AppAuthUser } from '~~/shared/types'
import { getSupabaseBrowserClient, readPersistedAuthSession } from '~/utils/supabase/client'
import { isBrowserOffline } from '~/utils/offline/network'
import { assertWritable, clearOfflineLibrary } from '~/composables/useOfflineMode'

type SessionTokens = { access_token: string; refresh_token: string }

function mapUser(user: User | null | undefined): AppAuthUser | null {
  if (!user) return null
  const meta = user.user_metadata ?? {}
  const email = user.email ?? null
  return {
    id: user.id,
    email,
    pendingEmail: user.new_email ?? null,
    displayName: typeof meta.display_name === 'string' ? meta.display_name.trim() || null : null,
    firstName: (meta.first_name as string | undefined) ?? null,
    lastName: (meta.last_name as string | undefined) ?? null,
    username: (meta.username as string | undefined) ?? null,
    telegramId: (meta.telegram_id as number | undefined) ?? null,
    languageCode: (meta.language_code as string | undefined) ?? null,
    photoUrl: (meta.photo_url as string | undefined) ?? null,
    hasRealEmail: Boolean(email) && !isSyntheticTelegramEmail(email),
  }
}

/** Name used in team lists / join / create. */
export function resolveAuthDisplayName(user: AppAuthUser | null | undefined): string {
  // Fallback is intentional English key-neutral label; UI should prefer t('members.guestName')
  if (!user) return 'Member'
  return (
    user.displayName?.trim() ||
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.username?.trim() ||
    (user.hasRealEmail && user.email) ||
    'Member'
  )
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AppAuthUser | null>(null)
  const session = ref<Session | null>(null)
  const ready = ref(false)
  let initPromise: Promise<void> | null = null

  function applySession(next: Session | null) {
    session.value = next
    user.value = mapUser(next?.user)
  }

  function restorePersistedSession() {
    const persisted = readPersistedAuthSession()
    if (!persisted) return false
    applySession(persisted)
    return true
  }

  async function bootstrap() {
    try {
      const config = useRuntimeConfig()
      if (!config.public.supabaseUrl || !config.public.supabaseAnonKey) return
      const supabase = getSupabaseBrowserClient()
      // Сохранённая сессия поднимает экран сразу, refresh догоняет следом.
      const restored = restorePersistedSession()
      if (!restored || !isBrowserOffline()) {
        const sessionRead = supabase.auth.getSession()
        const timed = restored
          ? await Promise.race([
              sessionRead,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
            ])
          : await sessionRead
        if (timed?.data.session) applySession(timed.data.session)
        if (!timed) {
          const before = session.value?.access_token
          void sessionRead
            .then(({ data }) => {
              // Не затираем сессию, которую за это время успел выдать повторный вход.
              if (data.session && session.value?.access_token === before) applySession(data.session)
            })
            .catch(() => undefined)
        }
      }

      supabase.auth.onAuthStateChange((_event, next) => {
        // Refresh без сети не должен закрывать локальный просмотр.
        if (!next && restorePersistedSession()) return
        applySession(next)
      })
    } catch (e) {
      console.error('[auth] init failed', e)
    } finally {
      ready.value = true
    }
  }

  function init() {
    if (ready.value) return Promise.resolve()
    initPromise ??= bootstrap()
    return initPromise
  }

  async function refreshUser() {
    const { data, error } = await getSupabaseBrowserClient().auth.getUser()
    if (error) throw error
    user.value = mapUser(data.user)
    return user.value
  }

  async function setSessionFromTokens({ access_token, refresh_token }: SessionTokens) {
    const { data, error } = await getSupabaseBrowserClient().auth.setSession({ access_token, refresh_token })
    if (error) throw error
    applySession(data.session)
    return user.value
  }

  function authHeaders() {
    const token = session.value?.access_token
    if (!token) throw new Error(appT('errors.noSession'))
    return { Authorization: `Bearer ${token}` }
  }

  async function signInWithTelegram(initDataRaw: string) {
    const tokens = await $fetch<SessionTokens>('/api/auth/telegram', {
      method: 'POST',
      body: { initData: initDataRaw },
    })
    return setSessionFromTokens(tokens)
  }

  async function signInWithEmail(email: string) {
    const { error } = await getSupabaseBrowserClient().auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    })
    if (error) throw error
  }

  /** Local/dev login without Magic Link email (needs ALLOW_TELEGRAM_DEV_MOCK). */
  async function signInWithDevSession(email: string) {
    const tokens = await $fetch<SessionTokens>('/api/auth/dev-session', {
      method: 'POST',
      body: { email: email.trim().toLowerCase() },
    })
    return setSessionFromTokens(tokens)
  }

  /**
   * Attach a real inbox via service role (no Auth email send — avoids Free rate limit).
   * May return a refreshed session when accounts were merged.
   */
  async function linkEmail(email: string) {
    assertWritable()
    const trimmed = email.trim().toLowerCase()
    if (!trimmed.includes('@') || isSyntheticTelegramEmail(trimmed)) {
      throw new Error(appT('errors.invalidEmail'))
    }

    const result = await $fetch<{ access_token: string | null; refresh_token: string | null }>(
      '/api/account/link-email',
      { method: 'POST', body: { email: trimmed }, headers: authHeaders() },
    )

    if (result.access_token && result.refresh_token) {
      return setSessionFromTokens({ access_token: result.access_token, refresh_token: result.refresh_token })
    }
    return refreshUser()
  }

  /** Stamp Telegram identity onto the current (usually email) account. */
  async function linkTelegram(initDataRaw: string) {
    assertWritable()
    await $fetch('/api/account/link-telegram', {
      method: 'POST',
      body: { initData: initDataRaw },
      headers: authHeaders(),
    })
    return refreshUser()
  }

  async function signOut() {
    const userId = user.value?.id
    await getSupabaseBrowserClient().auth.signOut()
    applySession(null)
    useSongCache().clearSongs()
    useSetlistCache().clearSetlists()
    await clearOfflineLibrary(userId)
  }

  async function updateDisplayName(name: string) {
    assertWritable()
    const trimmed = name.trim()
    if (!trimmed) throw new Error(appT('errors.nameRequired'))
    if (trimmed.length > 80) throw new Error(appT('errors.nameTooLong'))

    const supabase = getSupabaseBrowserClient()
    const { data, error } = await supabase.auth.updateUser({ data: { display_name: trimmed } })
    if (error) throw error

    const { error: rpcError } = await supabase.rpc('update_my_display_name', { p_name: trimmed })
    if (rpcError) throw rpcError

    user.value = mapUser(data.user)
    if (session.value) session.value = { ...session.value, user: data.user }
    return trimmed
  }

  const isAuthenticated = computed(() => Boolean(session.value && user.value))
  const displayLabel = computed(() => (user.value ? resolveAuthDisplayName(user.value) : ''))

  return {
    user,
    session,
    ready,
    isAuthenticated,
    displayLabel,
    init,
    restorePersistedSession,
    refreshUser,
    signInWithTelegram,
    signInWithEmail,
    signInWithDevSession,
    linkEmail,
    linkTelegram,
    updateDisplayName,
    signOut,
  }
})
