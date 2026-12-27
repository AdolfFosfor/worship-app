import { retrieveRawInitData } from '@tma.js/sdk-vue'
import { localStore, sessionStore } from '~/utils/storage'
import {
  currentUrlLaunchQuery,
  isDevMockInitData,
  stripLaunchParamsQuery,
  telegramWindow,
} from '~/utils/telegram/launchParams'

const CACHE_KEY = 'worship-tg-launch'
const SESSION_KEY = 'tapps/launchParams'

type LaunchCache = {
  launch: string
  initData: string
  savedAt: number
}

/** Реальный транспорт Telegram Mini App: native proxy, iframe или WebApp. */
export function hasTelegramTransport(): boolean {
  const win = telegramWindow()
  if (typeof win.TelegramWebviewProxy?.postEvent === 'function' || window.parent !== window) return true
  const webApp = win.Telegram?.WebApp
  return Boolean(webApp && (webApp.initData || typeof webApp.postEvent === 'function'))
}

export function clearSessionLaunch() {
  sessionStore.remove(SESSION_KEY)
}

function initDataFromLaunch(launch: string | null | undefined): string | undefined {
  const raw = launch?.trim()
  return (raw && new URLSearchParams(raw).get('tgWebAppData')?.trim()) || undefined
}

function looksLikeInitData(raw: string | null | undefined): raw is string {
  const value = raw?.trim()
  if (!value) return false
  const params = new URLSearchParams(value)
  return Boolean(params.get('hash') && params.get('user') && params.get('auth_date'))
}

function isRealInitData(raw: string | null | undefined): raw is string {
  return looksLikeInitData(raw) && !isDevMockInitData(raw)
}

function authDateOf(raw: string): number {
  const value = Number(new URLSearchParams(raw).get('auth_date'))
  return Number.isFinite(value) ? value : 0
}

function readSessionLaunch(): string | undefined {
  const stored = sessionStore.get(SESSION_KEY)
  if (!stored) return undefined
  try {
    const parsed = JSON.parse(stored) as unknown
    return typeof parsed === 'string' && parsed.trim() ? parsed : undefined
  } catch {
    return stored.trim() || undefined
  }
}

function readCache(): LaunchCache | null {
  const parsed = localStore.getJson(CACHE_KEY) as Partial<LaunchCache> | null
  if (!parsed || typeof parsed.initData !== 'string' || !isRealInitData(parsed.initData)) return null
  return {
    launch: typeof parsed.launch === 'string' ? parsed.launch : '',
    initData: parsed.initData.trim(),
    savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
  }
}

function writeCache(launch: string, initData: string) {
  if (!isRealInitData(initData)) return
  const payload: LaunchCache = {
    launch: launch || `tgWebAppPlatform=unknown&tgWebAppVersion=8.0&tgWebAppData=${encodeURIComponent(initData)}`,
    initData,
    savedAt: Date.now(),
  }
  localStore.setJson(CACHE_KEY, payload)
}

function readWebAppInitData(): string | undefined {
  return telegramWindow().Telegram?.WebApp?.initData?.trim() || undefined
}

function navigationInitData(): string | undefined {
  const nav = performance.getEntriesByType('navigation')[0]
  return nav?.name ? initDataFromLaunch(stripLaunchParamsQuery(nav.name)) : undefined
}

function canRestoreCachedLaunch(): boolean {
  if (hasTelegramTransport()) return true
  const url = currentUrlLaunchQuery()
  if (url.includes('tgWebAppData') || url.includes('tgWebAppPlatform')) return true
  const sessionData = initDataFromLaunch(readSessionLaunch())
  return Boolean(sessionData && !isDevMockInitData(sessionData))
}

function rememberFromLiveSources() {
  const urlLaunch = currentUrlLaunchQuery()
  const urlData = initDataFromLaunch(urlLaunch)
  if (isRealInitData(urlData)) {
    writeCache(urlLaunch, urlData)
    return
  }
  const sessionLaunch = readSessionLaunch() || ''
  const live = [readWebAppInitData(), initDataFromLaunch(sessionLaunch)].find(isRealInitData)
  if (live) writeCache(sessionLaunch, live)
}

function hashLooksLikeAuthCallback(hash: string): boolean {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  return ['access_token', 'refresh_token', 'code', 'error'].some((key) => params.has(key))
}

/** Вернуть launch-параметры в hash, чтобы reload WebView не терял initData. */
export function persistLaunchParamsInUrl() {
  try {
    const { hash, pathname, search } = window.location
    if (hashLooksLikeAuthCallback(hash) || initDataFromLaunch(currentUrlLaunchQuery())) return
    const launch = readCache()?.launch.trim()
    if (!launch || !initDataFromLaunch(launch) || !canRestoreCachedLaunch()) return
    history.replaceState(history.state, '', `${pathname}${search}#${launch}`)
  } catch {
    // ignore
  }
}

/**
 * До init SDK: сохранить свежие launch-параметры и вернуть их,
 * если WebView поднялся после сворачивания без hash и sessionStorage.
 */
export function prepareTelegramLaunchParams() {
  rememberFromLiveSources()

  const live = initDataFromLaunch(currentUrlLaunchQuery())
    || readWebAppInitData()
    || initDataFromLaunch(readSessionLaunch())
    || navigationInitData()

  if (!looksLikeInitData(live)) {
    const cached = canRestoreCachedLaunch() ? readCache() : null
    if (!cached) return
    if (cached.launch.trim()) sessionStore.setJson(SESSION_KEY, cached.launch)
  }
  persistLaunchParamsInUrl()
}

function pickNewest(candidates: Array<string | undefined>): string | undefined {
  let best: string | undefined
  let bestDate = -1
  for (const candidate of candidates) {
    const raw = candidate?.trim()
    if (!looksLikeInitData(raw)) continue
    const date = authDateOf(raw)
    if (!best || date > bestDate) {
      best = raw
      bestDate = date
    }
  }
  return best
}

/**
 * Prefer `tgWebAppData` from the launch URL — Telegram refreshes it on open,
 * while `retrieveRawInitData()` / sessionStorage can stay stale for a day+.
 * After сворачивания hash и sessionStorage часто пустые — тогда берём кэш.
 */
export function readTelegramInitDataRaw(): string | undefined {
  prepareTelegramLaunchParams()

  const urlLaunch = currentUrlLaunchQuery()
  const urlData = initDataFromLaunch(urlLaunch)
  const webApp = readWebAppInitData()
  const sessionLaunch = readSessionLaunch()
  const sessionData = initDataFromLaunch(sessionLaunch)
  const navData = navigationInitData()

  let retrieved: string | undefined
  try {
    retrieved = retrieveRawInitData() || undefined
  } catch {
    retrieved = undefined
  }

  const live = pickNewest([urlData, webApp, sessionData, navData, retrieved])
  if (live) {
    writeCache(urlData === live ? urlLaunch : (sessionLaunch || readCache()?.launch || ''), live)
    return live
  }

  // Mock / неполная строка: вернуть то, что есть, чтобы dev-вход не сломался.
  const fallback = [urlData, webApp, retrieved, sessionData, navData].map((item) => item?.trim()).find(Boolean)
  if (fallback) return fallback
  return canRestoreCachedLaunch() ? readCache()?.initData : undefined
}

export async function waitForTelegramInitData(timeoutMs = 2400): Promise<string | undefined> {
  const started = Date.now()
  let delay = 40
  while (Date.now() - started < timeoutMs) {
    const raw = readTelegramInitDataRaw()?.trim()
    if (raw) return raw
    await new Promise((resolve) => setTimeout(resolve, delay))
    delay = Math.min(Math.round(delay * 1.6), 280)
  }
  return readTelegramInitDataRaw()?.trim() || undefined
}
