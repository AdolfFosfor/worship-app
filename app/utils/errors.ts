import {
  APP_LOCALE_STORAGE_KEY,
  isAppLocale,
  type AppLocale,
} from '~~/shared/i18n/locales'
import { translate } from '~~/shared/i18n/messages'
import { localStore } from '~/utils/storage'

/** Перевод вне setup (сторы, утилиты). */
export function appT(key: string): string {
  const lang = document.documentElement.lang
  const stored = localStore.get(APP_LOCALE_STORAGE_KEY)
  const locale: AppLocale = isAppLocale(lang) ? lang : isAppLocale(stored) ? stored : 'en'
  return translate(locale, key)
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

/** Как errorMessage, но читает и message у PostgrestError-подобных объектов. */
export function errorDetail(error: unknown, fallback: string): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const { message } = error as { message: unknown }
    if (typeof message === 'string' && message) return message
  }
  return fallback
}

type HttpErrorLike = {
  statusCode?: number
  status?: number
  data?: { statusMessage?: string; message?: string }
}

export function httpErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 0
  const e = error as HttpErrorLike
  return Number(e.statusCode ?? e.status ?? 0)
}

export function httpErrorDetail(error: unknown): string {
  if (error && typeof error === 'object' && 'data' in error) {
    const { data } = error as HttpErrorLike
    return String(data?.statusMessage || data?.message || '')
  }
  return errorMessage(error, '')
}
