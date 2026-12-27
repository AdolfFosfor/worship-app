import type { ThemeParamsType } from '@tma.js/sdk-vue'
import { DEV_MOCK_HASH } from '~~/shared/devMock'

type TelegramWindow = Window & {
  TelegramWebviewProxy?: { postEvent?: unknown }
  Telegram?: {
    WebApp?: {
      initData?: string
      postEvent?: unknown
      initDataUnsafe?: { user?: { language_code?: string } }
    }
  }
}

export function telegramWindow(): TelegramWindow {
  return window as TelegramWindow
}

/** Strip URL to launch-params query — same idea as @tma.js/bridge. */
export function stripLaunchParamsQuery(url: string): string {
  return url.replace(/^[^?#]*[?#]/, '').replace(/[?#]/g, '&')
}

export function currentUrlLaunchQuery(): string {
  return stripLaunchParamsQuery(window.location.href)
}

/** True when Telegram (or a hash preview) passed launch params in the URL. */
export function hasUrlLaunchParams(): boolean {
  const params = new URLSearchParams(currentUrlLaunchQuery())
  return params.has('tgWebAppPlatform') || params.has('tgWebAppData') || params.has('tgWebAppThemeParams')
}

/** `tgWebAppThemeParams` из URL — чтобы не перетереть реальную тему Telegram dev-моком. */
export function readTelegramThemeFromLocation(): ThemeParamsType | null {
  try {
    const encoded = new URLSearchParams(currentUrlLaunchQuery()).get('tgWebAppThemeParams')
    if (!encoded) return null
    const theme = JSON.parse(encoded) as ThemeParamsType | null
    return theme?.bg_color || theme?.secondary_bg_color ? theme : null
  } catch {
    return null
  }
}

/** Dev-mock из `applyTelegramDevMock` — не считать данными Telegram. */
export function isDevMockInitData(raw: string): boolean {
  return new URLSearchParams(raw).get('hash') === DEV_MOCK_HASH
}

/** Парсит user из сырого initData (query string). */
export function parseTelegramUserFromInitData(raw: string | null | undefined): { id?: number, language_code?: string } | null {
  try {
    const userJson = raw ? new URLSearchParams(raw).get('user') : null
    const user = userJson ? JSON.parse(userJson) as Record<string, unknown> | null : null
    if (!user || typeof user !== 'object') return null
    return {
      id: typeof user.id === 'number' ? user.id : undefined,
      language_code: typeof user.language_code === 'string' ? user.language_code : undefined,
    }
  } catch {
    return null
  }
}
