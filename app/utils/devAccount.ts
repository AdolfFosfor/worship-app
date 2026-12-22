import {
  DEV_PARTNER_TELEGRAM_USER_ID,
  DEV_SANDBOX_MOCK_USER,
} from '~~/shared/devMock'

/** Второй дев-аккаунт: `?devAccount=fkidway`. Сброс: `?devAccount=owner`. */
export const DEV_ACCOUNT_STORAGE_KEY = 'worship-dev-account'
export const DEV_SANDBOX_STORAGE_KEY = 'worship-dev-sandbox'

export const DEV_FKIDWAY_EMAIL = `tg_${DEV_PARTNER_TELEGRAM_USER_ID}@telegram.local`

export type DevAccount = 'owner' | 'fkidway' | 'sandbox'

function readQueryAccount(): string | null {
  if (!import.meta.client) return null
  try {
    return new URLSearchParams(window.location.search).get('devAccount')
  } catch {
    return null
  }
}

function readQueryFlag(key: string): string | null {
  if (!import.meta.client) return null
  try {
    return new URLSearchParams(window.location.search).get(key)
  } catch {
    return null
  }
}

/** Песочница 10001: `?devSandbox=1` / `?devSandbox=0`. */
export function isDevSandboxMock(): boolean {
  if (!import.meta.client) return false
  try {
    const flag = readQueryFlag('devSandbox')
    if (flag === '1' || flag === 'true') {
      sessionStorage.setItem(DEV_SANDBOX_STORAGE_KEY, '1')
      sessionStorage.removeItem(DEV_ACCOUNT_STORAGE_KEY)
      return true
    }
    if (flag === '0' || flag === 'false') {
      sessionStorage.removeItem(DEV_SANDBOX_STORAGE_KEY)
      return false
    }
    return sessionStorage.getItem(DEV_SANDBOX_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

export function resolveDevAccount(): DevAccount {
  if (!import.meta.client) return 'owner'
  if (isDevSandboxMock()) return 'sandbox'
  const query = readQueryAccount()
  try {
    if (query === 'fkidway') {
      sessionStorage.setItem(DEV_ACCOUNT_STORAGE_KEY, 'fkidway')
      return 'fkidway'
    }
    if (query === 'owner' || query === '0') {
      sessionStorage.removeItem(DEV_ACCOUNT_STORAGE_KEY)
      return 'owner'
    }
    return sessionStorage.getItem(DEV_ACCOUNT_STORAGE_KEY) === 'fkidway'
      ? 'fkidway'
      : 'owner'
  } catch {
    return query === 'fkidway' ? 'fkidway' : 'owner'
  }
}

export function isFkidwayDevAccount(): boolean {
  return resolveDevAccount() === 'fkidway'
}

/** Переключить mock-аккаунт этой вкладки и перелогиниться. */
export function switchDevMockAccount(account: 'owner' | 'fkidway') {
  if (!import.meta.client) return
  const url = new URL(window.location.href)
  url.searchParams.set('devSandbox', '0')
  url.searchParams.set('devAccount', account)
  window.location.assign(url.toString())
}

export { DEV_SANDBOX_MOCK_USER }
