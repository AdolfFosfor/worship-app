import { defineStore } from 'pinia'
import type { Session, User } from '@supabase/supabase-js'
import type { AuthUser as AppAuthUser } from '~~/shared/types'
import { getSupabaseBrowserClient, readPersistedAuthSession } from '~/utils/supabase/client'
import { isBrowserOffline } from '~/utils/offline/network'
import { assertWritable, clearOfflineLibrary } from '~/composables/useOfflineMode'

const TELEGRAM_EMAIL_SUFFIX = '@telegram.local'

function isSyntheticTelegramEmail(email: string | null | undefined): boolean {
  return Boolean(email?.toLowerCase().endsWith(TELEGRAM_EMAIL_SUFFIX))
}

function mapUser(user: User | null): AppAuthUser | null {
  if (!user) return null
  const meta = user.user_metadata ?? {}
  const email = user.email ?? null
  const pendingEmail = user.new_email ?? null
  const displayName =
    typeof meta.display_name === 'string' ? meta.display_name.trim() || null : null
  return {
    id: user.id,
    email,
    pendingEmail,
    displayName,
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
  if (user.displayName?.trim()) return user.displayName.trim()
  const fromTelegram = [user.firstName, user.lastName].filter(Boolean).join(' ').trim()
  if (fromTelegram) return fromTelegram
  if (user.username?.trim()) return user.username.trim()
  if (user.hasRealEmail && user.email) return user.email
  return 'Member'
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AppAuthUser | null>(null)
  const session = ref<Session | null>(null)
  const ready = ref(false)
  const loading = ref(false)
  const error = ref<string | null>(null)

  let unsubscribe: (() => void) | null = null

  let initPromise: Promise<void> | null = null

  async function init() {
    if (!import.meta.client) return
    if (ready.value) return
    if (initPromise) return initPromise

    initPromise = (async () => {
      loading.value = true
      error.value = null
      try {
        const config = useRuntimeConfig()
        if (!config.public.supabaseUrl || !config.public.supabaseAnonKey) {
          error.value = 'Supabase не настроен (.env)'
          return
        }
        const supabase = getSupabaseBrowserClient()
        const persisted = readPersistedAuthSession()
        // Сохранённая сессия поднимает экран сразу, refresh догоняет следом.
        if (persisted) {
          session.value = persisted as typeof session.value
          user.value = mapUser(persisted.user as Parameters<typeof mapUser>[0])
        }
        if (!persisted || !isBrowserOffline()) {
          const sessionRead = supabase.auth.getSession()
          const timed = persisted
            ? await Promise.race([
                sessionRead,
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
              ])
            : await sessionRead
          if (timed?.data.session) {
            session.value = timed.data.session
            user.value = mapUser(timed.data.session.user ?? null)
          } else if (!session.value && persisted) {
            session.value = persisted as typeof session.value
            user.value = mapUser(persisted.user as Parameters<typeof mapUser>[0])
          }
          if (persisted && !timed) {
            void sessionRead.then(({ data }) => {
              if (!data.session) return
              session.value = data.session
              user.value = mapUser(data.session.user ?? null)
            }).catch(() => undefined)
          }
        }

        if (unsubscribe) unsubscribe()
        const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
          // Refresh без сети не должен закрывать локальный просмотр.
          if (!next && restorePersistedSession()) return
          session.value = next
          user.value = mapUser(next?.user ?? null)
        })
        unsubscribe = () => sub.subscription.unsubscribe()
      } catch (e) {
        error.value = e instanceof Error ? e.message : 'Auth init failed'
      } finally {
        ready.value = true
        loading.value = false
      }
    })()

    return initPromise
  }

  async function refreshUser() {
    const supabase = getSupabaseBrowserClient()
    const { data, error: getError } = await supabase.auth.getUser()
    if (getError) throw getError
    user.value = mapUser(data.user)
    return user.value
  }

  async function signInWithTelegram(initDataRaw: string) {
    loading.value = true
    error.value = null
    try {
      const result = await $fetch<{
        access_token: string
        refresh_token: string
      }>('/api/auth/telegram', {
        method: 'POST',
        body: { initData: initDataRaw },
      })

      const supabase = getSupabaseBrowserClient()
      const { data, error: setError } = await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      })
      if (setError) throw setError
      session.value = data.session
      user.value = mapUser(data.session?.user ?? null)
      return user.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось войти через Telegram'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function signInWithEmail(email: string) {
    loading.value = true
    error.value = null
    try {
      const supabase = getSupabaseBrowserClient()
      const redirectTo = import.meta.client ? `${window.location.origin}/auth/callback` : undefined
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: { emailRedirectTo: redirectTo },
      })
      if (otpError) throw otpError
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось отправить ссылку'
      throw e
    } finally {
      loading.value = false
    }
  }

  /** Local/dev login without Magic Link email (needs ALLOW_TELEGRAM_DEV_MOCK). */
  async function signInWithDevSession(email: string) {
    loading.value = true
    error.value = null
    try {
      const result = await $fetch<{
        access_token: string
        refresh_token: string
      }>('/api/auth/dev-session', {
        method: 'POST',
        body: { email: email.trim().toLowerCase() },
      })

      const supabase = getSupabaseBrowserClient()
      const { data, error: setError } = await supabase.auth.setSession({
        access_token: result.access_token,
        refresh_token: result.refresh_token,
      })
      if (setError) throw setError
      session.value = data.session
      user.value = mapUser(data.session?.user ?? null)
      return user.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось войти'
      throw e
    } finally {
      loading.value = false
    }
  }

  /**
   * Attach a real inbox via service role (no Auth email send — avoids Free rate limit).
   * May return a refreshed session when accounts were merged.
   */
  async function linkEmail(email: string) {
    assertWritable()
    loading.value = true
    error.value = null
    try {
      const trimmed = email.trim().toLowerCase()
      if (!trimmed || !trimmed.includes('@')) {
        throw new Error('Укажите корректный email')
      }
      if (isSyntheticTelegramEmail(trimmed)) {
        throw new Error('Укажите настоящий email, не Telegram')
      }
      if (!session.value?.access_token) {
        throw new Error('Нет активной сессии')
      }

      const result = await $fetch<{
        ok: boolean
        email?: string | null
        access_token: string | null
        refresh_token: string | null
      }>('/api/account/link-email', {
        method: 'POST',
        body: { email: trimmed },
        headers: {
          Authorization: `Bearer ${session.value.access_token}`,
        },
      })

      const supabase = getSupabaseBrowserClient()
      if (result.access_token && result.refresh_token) {
        const { data, error: setError } = await supabase.auth.setSession({
          access_token: result.access_token,
          refresh_token: result.refresh_token,
        })
        if (setError) throw setError
        session.value = data.session
        user.value = mapUser(data.session?.user ?? null)
      } else {
        await refreshUser()
      }
      return user.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось привязать email'
      throw e
    } finally {
      loading.value = false
    }
  }

  /** Stamp Telegram identity onto the current (usually email) account. */
  async function linkTelegram(initDataRaw: string) {
    assertWritable()
    loading.value = true
    error.value = null
    try {
      if (!session.value?.access_token) {
        throw new Error('Нет активной сессии')
      }
      await $fetch('/api/account/link-telegram', {
        method: 'POST',
        body: { initData: initDataRaw },
        headers: {
          Authorization: `Bearer ${session.value.access_token}`,
        },
      })
      await refreshUser()
      return user.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось привязать Telegram'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function signOut() {
    const userId = user.value?.id
    const supabase = getSupabaseBrowserClient()
    await supabase.auth.signOut()
    session.value = null
    user.value = null
    useSongCache().clearSongs()
    useSetlistCache().clearSetlists()
    await clearOfflineLibrary(userId)
  }

  async function updateDisplayName(name: string) {
    assertWritable()
    const trimmed = name.trim()
    if (!trimmed) throw new Error('Введите имя')
    if (trimmed.length > 80) throw new Error('Слишком длинное имя')

    loading.value = true
    error.value = null
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: updateError } = await supabase.auth.updateUser({
        data: { display_name: trimmed },
      })
      if (updateError) throw updateError

      const { error: rpcError } = await supabase.rpc('update_my_display_name', {
        p_name: trimmed,
      })
      if (rpcError) throw rpcError

      user.value = mapUser(data.user)
      session.value = session.value
        ? { ...session.value, user: data.user }
        : session.value

      return trimmed
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось сохранить имя'
      throw e
    } finally {
      loading.value = false
    }
  }

  function restorePersistedSession() {
    const persisted = readPersistedAuthSession()
    if (!persisted?.access_token || !persisted.user?.id) return false
    session.value = persisted as Session
    user.value = mapUser(persisted.user as User)
    return Boolean(session.value && user.value)
  }

  const isAuthenticated = computed(() => Boolean(session.value && user.value))
  const displayLabel = computed(() => {
    if (!user.value) return ''
    return resolveAuthDisplayName(user.value)
  })

  return {
    user,
    session,
    ready,
    loading,
    error,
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
