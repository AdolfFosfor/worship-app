import { isStaleAuthSessionMessage } from '~~/shared/auth/sessionErrors'
import { useAuthStore } from '~/stores/auth'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { getSupabaseBrowserClient, readPersistedAuthSession } from '~/utils/supabase/client'
import { isBrowserOffline } from '~/utils/offline/network'
import { prepareTelegramLaunchParams } from '~/utils/telegram/launchParamsCache'
import { readDevSessionEmail, rememberDevSessionEmail } from '~/utils/devSessionEmail'
import { DEV_MOCK_USER } from '~/utils/telegram/devMock'
import { DEV_FKIDWAY_EMAIL, isFkidwayDevAccount } from '~/utils/devAccount'

let inflight: Promise<boolean> | null = null

function sessionStillFresh(expiresAt: number | undefined): boolean {
  if (!expiresAt) return true
  return expiresAt * 1000 - Date.now() > 45_000
}

async function readLiveSession() {
  const supabase = getSupabaseBrowserClient()
  const { data } = await supabase.auth.getSession()
  if (data.session) return data.session
  if (!isBrowserOffline()) return null
  return readPersistedAuthSession() as Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']
}

async function sessionRejectedAsStale(): Promise<boolean> {
  const supabase = getSupabaseBrowserClient()
  const { error } = await supabase.auth.getUser()
  if (!error) return false
  return isStaleAuthSessionMessage(error.message)
}

async function sessionLooksUsable(): Promise<boolean> {
  const auth = useAuthStore()
  const session = await readLiveSession()
  if (!session?.access_token) return false
  auth.session = session
  // Свежий локальный токен оставляем: getUser после фона часто падает из‑за сети
  // и раньше уводил на /login без initData.
  return sessionStillFresh(session.expires_at)
}

async function signInFromTelegram(wait: boolean): Promise<boolean> {
  const telegram = useTelegramApp()
  const auth = useAuthStore()
  prepareTelegramLaunchParams()
  const raw = wait
    ? await telegram.waitForInitDataRaw()
    : telegram.getInitDataRaw()
  if (!raw) return false
  try {
    await auth.signInWithTelegram(raw)
    return true
  } catch {
    return false
  }
}

async function trySavedDevSession(): Promise<boolean> {
  const config = useRuntimeConfig()
  const telegram = useTelegramApp()
  const auth = useAuthStore()
  if (!config.public.allowTelegramDevMock) return false
  if (telegram.isTelegramEnvironment.value) return false
  if (import.meta.dev === false && process.env.NODE_ENV === 'production') return false
  const fkidway = isFkidwayDevAccount()
  const email = fkidway ? DEV_FKIDWAY_EMAIL : readDevSessionEmail()
  if (!email) return false
  try {
    await auth.signInWithDevSession(email)
    if (!fkidway) rememberDevSessionEmail(email)
    return true
  } catch {
    return false
  }
}

export function isBrowserMockUser(): boolean {
  const telegram = useTelegramApp()
  const auth = useAuthStore()
  return (
    !telegram.isTelegramEnvironment.value
    && auth.user?.telegramId === DEV_MOCK_USER.id
  )
}

async function restoreTelegramSessionInner(options: {
  wait?: boolean
  remint?: boolean
}): Promise<boolean> {
  const auth = useAuthStore()
  const telegram = useTelegramApp()
  if (!auth.ready) await auth.init()

  prepareTelegramLaunchParams()

  // Без сети remint и getUser только задерживают уже сохранённую сессию.
  if (isBrowserOffline()) {
    if (!auth.isAuthenticated) auth.restorePersistedSession()
    return auth.isAuthenticated
  }

  const inTelegram = telegram.isTelegramEnvironment.value
  const mocked = telegram.isMocked.value
  if (!options.remint && auth.isAuthenticated && await sessionLooksUsable()) {
    if (!inTelegram && !mocked) return true
    if (!await sessionRejectedAsStale()) return true
  }

  if (inTelegram || mocked) {
    const signed = await signInFromTelegram(
      Boolean(options.wait) || mocked || !telegram.getInitDataRaw(),
    )
    if (signed) return true
  }
  if (!inTelegram && (!auth.isAuthenticated || isBrowserMockUser())) {
    const restored = await trySavedDevSession()
    if (restored) return true
  }

  const session = await readLiveSession()
  if (session?.access_token) {
    auth.session = session
    if (await sessionLooksUsable()) return true
    if (inTelegram || mocked) {
      const signed = await signInFromTelegram(true)
      if (signed) return true
    }
    return false
  }

  return false
}

/**
 * Восстановить вход после потери сессии или возврата Mini App из фона.
 * `remint` — как при холодном старте: обновить сессию из initData, если он есть.
 */
export async function restoreTelegramSession(options: {
  wait?: boolean
  remint?: boolean
} = {}): Promise<boolean> {
  if (inflight) return inflight
  inflight = restoreTelegramSessionInner(options).finally(() => {
    inflight = null
  })
  return inflight
}

export { trySavedDevSession }
