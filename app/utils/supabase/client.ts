import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { isFkidwayDevAccount } from '~/utils/devAccount'
import { localStore, sessionStore } from '~/utils/storage'

const AUTH_STORAGE_KEY = 'worship-auth-token'
const FKIDWAY_AUTH_STORAGE_KEY = 'worship-auth-token-fkidway'

/** Сессия из storage без сети: getSession офлайн может вернуть null после неудачного refresh. */
export function readPersistedAuthSession(): Session | null {
  const parsed = (
    isFkidwayDevAccount() ? sessionStore.getJson(FKIDWAY_AUTH_STORAGE_KEY) : localStore.getJson(AUTH_STORAGE_KEY)
  ) as (Partial<Session> & { currentSession?: Partial<Session> }) | null
  const session = parsed?.currentSession ?? parsed
  if (!session?.access_token || !session.refresh_token || !session.user?.id) return null
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    user: session.user,
  } as Session
}

type SbGlobal = typeof globalThis & {
  __worshipSupabase?: SupabaseClient
}

/**
 * Singleton across Vite HMR — otherwise a hot reload drops the in-memory
 * session and (if storage was empty/mismatched) leaves the app logged out
 * while the form still looks editable.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  const g = globalThis as SbGlobal
  if (g.__worshipSupabase) return g.__worshipSupabase

  const config = useRuntimeConfig()
  const url = config.public.supabaseUrl as string
  const anonKey = config.public.supabaseAnonKey as string
  if (!url || !anonKey) {
    throw new Error('Missing NUXT_PUBLIC_SUPABASE_URL or NUXT_PUBLIC_SUPABASE_ANON_KEY')
  }

  const fkidwayTab = isFkidwayDevAccount()
  g.__worshipSupabase = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !fkidwayTab,
      flowType: 'pkce',
      storageKey: fkidwayTab ? FKIDWAY_AUTH_STORAGE_KEY : AUTH_STORAGE_KEY,
      // Вторая вкладка держит сессию отдельно, иначе localStorage перелогинит основной аккаунт.
      storage: fkidwayTab ? window.sessionStorage : window.localStorage,
    },
  })
  return g.__worshipSupabase
}
