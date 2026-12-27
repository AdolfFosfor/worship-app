import { isStaleAuthSessionMessage } from '~~/shared/auth/sessionErrors'
import { useAuthStore } from '~/stores/auth'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { getSupabaseBrowserClient, readPersistedAuthSession } from '~/utils/supabase/client'
import { isBrowserOffline } from '~/utils/offline/network'
import { prepareTelegramLaunchParams } from '~/utils/telegram/launchParamsCache'
import { DEV_SANDBOX_MOCK_USER } from '~~/shared/devMock'
import { DEV_FKIDWAY_EMAIL, isFkidwayDevAccount, readDevSessionEmail, rememberDevSessionEmail } from '~/utils/devAccount'

type RestoreOptions = { wait?: boolean; remint?: boolean }

let inflight: Promise<boolean> | null = null

async function readLiveSession() {
  const { data } = await getSupabaseBrowserClient().auth.getSession()
  if (data.session) return data.session
  return isBrowserOffline() ? readPersistedAuthSession() : null
}

async function sessionRejectedAsStale(): Promise<boolean> {
  const { error } = await getSupabaseBrowserClient().auth.getUser()
  return Boolean(error) && isStaleAuthSessionMessage(error!.message)
}

async function sessionLooksUsable(): Promise<boolean> {
  const session = await readLiveSession()
  if (!session?.access_token) return false
  useAuthStore().session = session
  // Свежий локальный токен оставляем: getUser после фона часто падает из‑за сети
  // и раньше уводил на /login без initData.
  return !session.expires_at || session.expires_at * 1000 - Date.now() > 45_000
}

async function signInFromTelegram(wait: boolean): Promise<boolean> {
  const telegram = useTelegramApp()
  prepareTelegramLaunchParams()
  const raw = wait ? await telegram.waitForInitDataRaw() : telegram.getInitDataRaw()
  if (!raw) return false
  try {
    await useAuthStore().signInWithTelegram(raw)
    return true
  } catch {
    return false
  }
}

export async function trySavedDevSession(): Promise<boolean> {
  if (!useRuntimeConfig().public.allowTelegramDevMock) return false
  if (useTelegramApp().isTelegramEnvironment.value) return false
  if (!import.meta.dev && process.env.NODE_ENV === 'production') return false
  const fkidway = isFkidwayDevAccount()
  const email = fkidway ? DEV_FKIDWAY_EMAIL : readDevSessionEmail()
  try {
    await useAuthStore().signInWithDevSession(email)
    if (!fkidway) rememberDevSessionEmail(email)
    return true
  } catch {
    return false
  }
}

export function isBrowserMockUser(): boolean {
  return !useTelegramApp().isTelegramEnvironment.value && useAuthStore().user?.telegramId === DEV_SANDBOX_MOCK_USER.id
}

async function restoreTelegramSessionInner(options: RestoreOptions): Promise<boolean> {
  const auth = useAuthStore()
  const telegram = useTelegramApp()
  await auth.init()

  prepareTelegramLaunchParams()

  // Без сети remint и getUser только задерживают уже сохранённую сессию.
  if (isBrowserOffline()) {
    if (!auth.isAuthenticated) auth.restorePersistedSession()
    return auth.isAuthenticated
  }

  const inTelegram = telegram.isTelegramEnvironment.value
  const mocked = telegram.isMocked.value
  const canMint = inTelegram || mocked
  if (!options.remint && auth.isAuthenticated && (await sessionLooksUsable())) {
    if (!canMint || !(await sessionRejectedAsStale())) return true
  }

  if (canMint && (await signInFromTelegram(Boolean(options.wait) || mocked || !telegram.getInitDataRaw()))) {
    return true
  }
  if (!inTelegram && (!auth.isAuthenticated || isBrowserMockUser()) && (await trySavedDevSession())) {
    return true
  }

  const session = await readLiveSession()
  if (!session?.access_token) return false
  auth.session = session
  if (await sessionLooksUsable()) return true
  return canMint && signInFromTelegram(true)
}

/**
 * Восстановить вход после потери сессии или возврата Mini App из фона.
 * `remint` — как при холодном старте: обновить сессию из initData, если он есть.
 */
export function restoreTelegramSession(options: RestoreOptions = {}): Promise<boolean> {
  inflight ??= restoreTelegramSessionInner(options).finally(() => {
    inflight = null
  })
  return inflight
}
