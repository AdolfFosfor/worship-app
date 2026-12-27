import {
  APP_LOCALE_OPTIONS,
  APP_LOCALE_STORAGE_KEY,
  APP_LOCALE_TG_KEY,
  isAppLocale,
  normalizeAppLocale,
  type AppLocale,
} from '~~/shared/i18n/locales'
import { localizeSessionTitle, translate } from '~~/shared/i18n/messages'
import { pluralForm } from '~~/shared/i18n/plural'
import { isSongThemeId, isSongType } from '~~/shared/songs/library'
import { formatServiceDatePill } from '~/utils/dates'
import { localStore, sessionStore } from '~/utils/storage'
import { readTelegramLocaleFromClient } from '~/utils/telegram/localeFromInitData'

const DEFAULT_LOCALE: AppLocale = 'en'
const MENU_SYNCED_KEY = 'worship-menu-synced-lang'

let menuSyncInFlight: string | null = null

function detectFromNavigator(): AppLocale | null {
  const candidates = [...(navigator.languages ?? []), navigator.language]
  for (const raw of candidates) {
    const match = normalizeAppLocale(raw)
    if (match) return match
  }
  return null
}

function readTelegramLocale(): AppLocale | null {
  return readTelegramLocaleFromClient()?.locale ?? null
}

function isTelegramClient(): boolean {
  try {
    const telegram = useTelegramApp()
    return telegram.isTelegramEnvironment.value || Boolean(telegram.getInitDataRaw())
  } catch {
    return false
  }
}

/**
 * Порядок:
 * 1) В Telegram: смена language_code (или первый снимок) → язык Telegram
 * 2) Сохранённый выбор в настройках (пока TG-язык тот же)
 * 3) Вне Telegram: настройки → система → en
 *
 * Navigator/система в Mini App не используются.
 */
function detectLocale(): AppLocale {
  const fromTg = readTelegramLocale()
  const stored = localStore.get(APP_LOCALE_STORAGE_KEY)
  const saved = isAppLocale(stored) ? stored : null

  if (fromTg) {
    // Первый снимок или реальная смена языка Telegram → всегда следуем TG
    if (fromTg !== localStore.get(APP_LOCALE_TG_KEY)) {
      localStore.set(APP_LOCALE_TG_KEY, fromTg)
      localStore.set(APP_LOCALE_STORAGE_KEY, fromTg)
      return fromTg
    }
    // TG не менялся — уважаем ручной выбор в настройках
    return saved ?? fromTg
  }

  if (saved) return saved
  // InitData есть/TMA, но locale не прочитали — не падаем в язык системы
  if (isTelegramClient()) return DEFAULT_LOCALE
  return detectFromNavigator() ?? DEFAULT_LOCALE
}

/**
 * App UI language (ru / ro / en).
 * Относительно языка Telegram-клиента; ручной выбор живёт, пока TG не сменится.
 */
export function useAppLocale() {
  const locale = useState<AppLocale>('app-locale', () => DEFAULT_LOCALE)

  function apply(next: AppLocale) {
    locale.value = next
    document.documentElement.lang = next
  }

  function setLocale(next: AppLocale) {
    if (!isAppLocale(next)) return
    apply(next)
    localStore.set(APP_LOCALE_STORAGE_KEY, next)
    const fromTg = readTelegramLocale()
    if (fromTg) localStore.set(APP_LOCALE_TG_KEY, fromTg)
  }

  function syncLocaleFromTelegram() {
    apply(detectLocale())
    // Menu Button — строго по language_code Telegram, не по системному языку
    void syncTelegramMenuButton()
  }

  function t(key: string, vars?: Record<string, string | number>) {
    return translate(locale.value, key, vars)
  }

  /** `prefix_one|few|many` с подстановкой `{count}`. */
  function tCount(prefix: string, count: number) {
    return t(`${prefix}_${pluralForm(count, locale.value)}`, { count })
  }

  function sessionTitle(title: string) {
    return localizeSessionTitle(title, locale.value)
  }

  function serviceDatePill(iso: string) {
    return formatServiceDatePill(iso, {
      locale: locale.value,
      todayPrefix: (date) => t('dates.todayPrefix', { date }),
    })
  }

  function songTypeLabel(type: string) {
    return isSongType(type) ? t(`songs.type.${type}`) : type
  }

  function songThemeLabel(theme: string) {
    return isSongThemeId(theme) ? t(`songs.theme.${theme}`) : theme
  }

  return {
    locale,
    songTypeLabel,
    songThemeLabel,
    localeOptions: APP_LOCALE_OPTIONS,
    setLocale,
    syncLocaleFromTelegram,
    t,
    tCount,
    sessionTitle,
    serviceDatePill,
  }
}

/** Per-chat Menu Button по language_code из initData. */
async function syncTelegramMenuButton() {
  try {
    const telegram = useTelegramApp()
    if (!telegram.isTelegramEnvironment.value) return
    const initData = telegram.getInitDataRaw()?.trim()
    if (!initData) return

    const tg = readTelegramLocaleFromClient()
    const langKey = (tg?.languageCode || tg?.locale || 'en').toLowerCase()
    if (menuSyncInFlight === langKey || sessionStore.get(MENU_SYNCED_KEY) === langKey) return

    menuSyncInFlight = langKey
    try {
      const res = await $fetch<{ ok?: boolean }>('/api/telegram/sync-menu', {
        method: 'POST',
        body: { initData },
      })
      if (res?.ok !== false) sessionStore.set(MENU_SYNCED_KEY, langKey)
    } finally {
      menuSyncInFlight = null
    }
  } catch {
    // retry next open
  }
}
