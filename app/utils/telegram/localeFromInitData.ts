import { normalizeAppLocale, type AppLocale } from '~~/shared/i18n/locales'
import { isDevMockInitData, parseTelegramUserFromInitData, telegramWindow } from '~/utils/telegram/launchParams'

/** language_code из классического window.Telegram.WebApp (fallback). */
function readWebAppLanguageCode(): string | null {
  const webApp = telegramWindow().Telegram?.WebApp
  const unsafe = webApp?.initDataUnsafe?.user?.language_code
  if (typeof unsafe === 'string' && unsafe.trim()) return unsafe.trim()
  return parseTelegramUserFromInitData(webApp?.initData)?.language_code?.trim() || null
}

/**
 * Язык UI/бота из актуального Telegram initData. Не использует navigator/систему.
 * Пустой language_code и неподдерживаемые IETF (de, uk…) → en.
 */
export function readTelegramLocaleFromClient(): { languageCode: string | null, locale: AppLocale } | null {
  let languageCode: string | null = null
  let hasUser = false

  try {
    const telegram = useTelegramApp()
    const raw = telegram.getInitDataRaw()
    const user = raw && !isDevMockInitData(raw) ? parseTelegramUserFromInitData(raw) : null
    if (user?.id) {
      hasUser = true
      languageCode = user.language_code?.trim() || null
    }
    if (!languageCode && telegram.isTelegramEnvironment.value) {
      const sdkUser = telegram.user.value
      if (sdkUser?.id) hasUser = true
      languageCode = sdkUser?.language_code?.trim() || null
    }
  } catch {
    // ignore
  }

  languageCode ||= readWebAppLanguageCode()
  if (!hasUser && !languageCode) return null
  return { languageCode, locale: normalizeAppLocale(languageCode) ?? 'en' }
}
