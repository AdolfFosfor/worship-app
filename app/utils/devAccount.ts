import { DEV_PARTNER_MOCK_USER } from '~~/shared/devMock'
import { telegramEmail } from '~~/shared/types/auth'
import { localStore, sessionStore } from '~/utils/storage'

/** Второй дев-аккаунт: `?devAccount=fkidway`. Сброс: `?devAccount=owner`. */
const DEV_ACCOUNT_STORAGE_KEY = 'worship-dev-account'
const DEV_SANDBOX_STORAGE_KEY = 'worship-dev-sandbox'

export const DEV_FKIDWAY_EMAIL = telegramEmail(DEV_PARTNER_MOCK_USER.id)

type DevAccount = 'owner' | 'fkidway' | 'sandbox'

function readQuery(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key)
}

/** Песочница 10001: `?devSandbox=1` / `?devSandbox=0`. */
function isDevSandboxMock(): boolean {
  const flag = readQuery('devSandbox')
  if (flag === '1' || flag === 'true') {
    sessionStore.set(DEV_SANDBOX_STORAGE_KEY, '1')
    sessionStore.remove(DEV_ACCOUNT_STORAGE_KEY)
    return true
  }
  if (flag === '0' || flag === 'false') {
    sessionStore.remove(DEV_SANDBOX_STORAGE_KEY)
    return false
  }
  return sessionStore.get(DEV_SANDBOX_STORAGE_KEY) === '1'
}

export function resolveDevAccount(): DevAccount {
  if (isDevSandboxMock()) return 'sandbox'
  const query = readQuery('devAccount')
  if (query === 'fkidway') {
    sessionStore.set(DEV_ACCOUNT_STORAGE_KEY, 'fkidway')
    return 'fkidway'
  }
  if (query === 'owner' || query === '0') {
    sessionStore.remove(DEV_ACCOUNT_STORAGE_KEY)
    return 'owner'
  }
  return sessionStore.get(DEV_ACCOUNT_STORAGE_KEY) === 'fkidway' ? 'fkidway' : 'owner'
}

export function isFkidwayDevAccount(): boolean {
  return resolveDevAccount() === 'fkidway'
}

/** Переключить mock-аккаунт этой вкладки и перелогиниться. */
export function switchDevMockAccount(account: 'owner' | 'fkidway') {
  const url = new URL(window.location.href)
  url.searchParams.set('devSandbox', '0')
  url.searchParams.set('devAccount', account)
  window.location.assign(url.toString())
}

/** LocalStorage key for last successful Dev Login email. */
const DEV_EMAIL_KEY = 'worship-dev-email'

/**
 * Основной аккаунт для локального Dev Login (без Magic Link).
 * Используется только при `allowTelegramDevMock` вне Telegram.
 */
export const DEV_SESSION_EMAIL = 'adolffosfor@gmail.com'

export function readDevSessionEmail(): string {
  return localStore.get(DEV_EMAIL_KEY)?.trim() || DEV_SESSION_EMAIL
}

export function rememberDevSessionEmail(email: string) {
  const trimmed = email.trim().toLowerCase()
  if (trimmed) localStore.set(DEV_EMAIL_KEY, trimmed)
}
