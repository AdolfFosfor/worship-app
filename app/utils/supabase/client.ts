import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isFkidwayDevAccount } from '~/utils/devAccount'

const AUTH_STORAGE_KEY = 'worship-auth-token'
const FKIDWAY_AUTH_STORAGE_KEY = 'worship-auth-token-fkidway'

/** Сессия из storage без сети: getSession офлайн может вернуть null после неудачного refresh. */
export function readPersistedAuthSession(): {
  access_token: string
  refresh_token: string
  expires_at?: number
  user: { id: string }
} | null {
  if (typeof window === 'undefined') return null
  const fkidway = isFkidwayDevAccount()
  const raw = (fkidway ? window.sessionStorage : window.localStorage).getItem(
    fkidway ? FKIDWAY_AUTH_STORAGE_KEY : AUTH_STORAGE_KEY,
  )
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as {
      access_token?: string
      refresh_token?: string
      expires_at?: number
      user?: { id?: string }
      currentSession?: {
        access_token?: string
        refresh_token?: string
        expires_at?: number
        user?: { id?: string }
      }
    }
    const session = parsed.currentSession ?? parsed
    if (!session.access_token || !session.refresh_token || !session.user?.id) return null
    return {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at,
      user: session.user as { id: string },
    }
  } catch {
    return null
  }
}

type SbGlobal = typeof globalThis & {
  __worshipSupabase?: SupabaseClient
}

export function createSupabaseBrowserClient(url: string, anonKey: string): SupabaseClient {
  const fkidwayTab = typeof window !== 'undefined' && isFkidwayDevAccount()
  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: !fkidwayTab,
      flowType: 'pkce',
      storageKey: fkidwayTab ? FKIDWAY_AUTH_STORAGE_KEY : AUTH_STORAGE_KEY,
      // Вторая вкладка держит сессию отдельно, иначе localStorage перелогинит основной аккаунт.
      storage:
        typeof window === 'undefined'
          ? undefined
          : fkidwayTab
            ? window.sessionStorage
            : window.localStorage,
    },
  })
}

/**
 * Singleton across Vite HMR — otherwise a hot reload drops the in-memory
 * session and (if storage was empty/mismatched) leaves the app logged out
 * while the form still looks editable.
 */
export function getSupabaseBrowserClient(): SupabaseClient {
  if (!import.meta.client) {
    throw new Error('Supabase browser client is only available on the client')
  }

  const g = globalThis as SbGlobal
  if (g.__worshipSupabase) return g.__worshipSupabase

  const config = useRuntimeConfig()
  const url = config.public.supabaseUrl as string
  const anonKey = config.public.supabaseAnonKey as string

  if (!url || !anonKey) {
    throw new Error('Missing NUXT_PUBLIC_SUPABASE_URL or NUXT_PUBLIC_SUPABASE_ANON_KEY')
  }

  g.__worshipSupabase = createSupabaseBrowserClient(url, anonKey)
  return g.__worshipSupabase
}
