import { appT, httpErrorStatus } from '~/utils/errors'
import { useAuthStore } from '~/stores/auth'
import { useTelegramApp } from '~/composables/useTelegramApp'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { trySavedDevSession } from '~/utils/auth/restoreTelegramSession'

export function bearer(token: string) {
  return { Authorization: `Bearer ${token}` }
}

export async function readAccessToken(): Promise<string> {
  const auth = useAuthStore()
  // Never refreshSession here — a stale refresh_token deletes the Auth session.
  const { data } = await getSupabaseBrowserClient().auth.getSession()
  if (data.session) auth.session = data.session
  return data.session?.access_token || auth.session?.access_token || ''
}

async function reissueAccessToken(): Promise<string> {
  const auth = useAuthStore()
  const telegram = useTelegramApp()
  if (telegram.isTelegramEnvironment.value) {
    const initDataRaw = await telegram.waitForInitDataRaw()
    if (!initDataRaw) return ''
    await auth.signInWithTelegram(initDataRaw)
  } else if (!(await trySavedDevSession())) {
    // Browser / Dev Login: remint from hardcoded/saved email (zombie JWT otherwise sticks).
    return ''
  }
  return auth.session?.access_token || ''
}

async function fetchWithSession<T>(url: string, method: 'GET' | 'POST'): Promise<T> {
  const token = (await readAccessToken()) || (await reissueAccessToken())
  if (!token) throw new Error(appT('errors.noSession'))
  const send = (value: string) => $fetch<T>(url, { method, headers: bearer(value) })
  try {
    return await send(token)
  } catch (err) {
    if (httpErrorStatus(err) !== 401) throw err
    const fresh = await reissueAccessToken()
    if (!fresh) throw err
    return send(fresh)
  }
}

/** POST с токеном; при 401 один раз перевыпускает сессию. */
export function postWithSession<T>(url: string): Promise<T> {
  return fetchWithSession<T>(url, 'POST')
}

/** GET с токеном; при 401 один раз перевыпускает сессию. */
export function getWithSession<T>(url: string): Promise<T> {
  return fetchWithSession<T>(url, 'GET')
}
