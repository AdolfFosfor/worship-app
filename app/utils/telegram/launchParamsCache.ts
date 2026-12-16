import { stripLaunchParamsQuery } from '~/utils/telegram/readLaunchTheme'
import { isDevMockInitData } from '~/utils/telegram/readInitDataUser'

const CACHE_KEY = 'worship-tg-launch'
const SESSION_KEY = 'tapps/launchParams'

type LaunchCache = {
  launch: string
  initData: string
  savedAt: number
}

/** Реальный транспорт Telegram Mini App: native proxy, iframe или WebApp. */
export function hasTelegramTransport(): boolean {
  if (!import.meta.client) return false
  const win = window as Window & {
    TelegramWebviewProxy?: { postEvent?: unknown }
    Telegram?: { WebApp?: { initData?: string; postEvent?: unknown } }
  }
  if (typeof win.TelegramWebviewProxy?.postEvent === 'function') return true
  if (window.parent !== window) return true
  const webApp = win.Telegram?.WebApp
  if (webApp && (webApp.initData || typeof webApp.postEvent === 'function')) return true
  return false
}

function readStorage(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(storage: Storage, key: string, value: string) {
  try {
    storage.setItem(key, value)
  } catch {
    // private mode / WebView storage blocked
  }
}

function launchQueryFromHref(href: string): string {
  try {
    return stripLaunchParamsQuery(href)
  } catch {
    return ''
  }
}

function initDataFromLaunch(launch: string | null | undefined): string | undefined {
  const raw = launch?.trim()
  if (!raw) return undefined
  try {
    const value = new URLSearchParams(raw).get('tgWebAppData')?.trim()
    return value || undefined
  } catch {
    return undefined
  }
}

function looksLikeInitData(raw: string | null | undefined): raw is string {
  const value = raw?.trim()
  if (!value) return false
  try {
    const params = new URLSearchParams(value)
    return Boolean(params.get('hash') && params.get('user') && params.get('auth_date'))
  } catch {
    return false
  }
}

function authDateOf(raw: string): number {
  try {
    const value = Number(new URLSearchParams(raw).get('auth_date'))
    return Number.isFinite(value) ? value : 0
  } catch {
    return 0
  }
}

function readSessionLaunch(): string | undefined {
  const stored = readStorage(sessionStorage, SESSION_KEY)
  if (!stored) return undefined
  try {
    const parsed = JSON.parse(stored) as unknown
    return typeof parsed === 'string' && parsed.trim() ? parsed : undefined
  } catch {
    return stored.trim() || undefined
  }
}

function readCache(): LaunchCache | null {
  const stored = readStorage(localStorage, CACHE_KEY)
  if (!stored) return null
  try {
    const parsed = JSON.parse(stored) as Partial<LaunchCache>
    if (!parsed || typeof parsed.initData !== 'string' || !looksLikeInitData(parsed.initData)) {
      return null
    }
    if (isDevMockInitData(parsed.initData)) return null
    return {
      launch: typeof parsed.launch === 'string' ? parsed.launch : '',
      initData: parsed.initData.trim(),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
    }
  } catch {
    return null
  }
}

function writeCache(launch: string, initData: string) {
  if (!looksLikeInitData(initData) || isDevMockInitData(initData)) return
  const payload: LaunchCache = {
    launch: launch || `tgWebAppPlatform=unknown&tgWebAppVersion=8.0&tgWebAppData=${encodeURIComponent(initData)}`,
    initData,
    savedAt: Date.now(),
  }
  writeStorage(localStorage, CACHE_KEY, JSON.stringify(payload))
}

function readWebAppInitData(): string | undefined {
  try {
    const webApp = (
      window as Window & { Telegram?: { WebApp?: { initData?: string } } }
    ).Telegram?.WebApp
    const raw = webApp?.initData?.trim()
    return raw || undefined
  } catch {
    return undefined
  }
}

function navigationLaunchQuery(): string {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return nav?.name ? launchQueryFromHref(nav.name) : ''
  } catch {
    return ''
  }
}

function currentUrlLaunchQuery(): string {
  try {
    return launchQueryFromHref(window.location.href)
  } catch {
    return ''
  }
}

function canRestoreCachedLaunch(): boolean {
  if (hasTelegramTransport()) return true
  const url = currentUrlLaunchQuery()
  if (url.includes('tgWebAppData') || url.includes('tgWebAppPlatform')) return true
  const session = readSessionLaunch()
  const sessionData = initDataFromLaunch(session)
  return Boolean(sessionData && !isDevMockInitData(sessionData))
}

function rememberFromLiveSources() {
  const urlLaunch = currentUrlLaunchQuery()
  const urlData = initDataFromLaunch(urlLaunch)
  if (urlData && looksLikeInitData(urlData) && !isDevMockInitData(urlData)) {
    writeCache(urlLaunch, urlData)
    return
  }

  const webApp = readWebAppInitData()
  if (webApp && looksLikeInitData(webApp) && !isDevMockInitData(webApp)) {
    const sessionLaunch = readSessionLaunch() || ''
    writeCache(sessionLaunch, webApp)
    return
  }

  const sessionLaunch = readSessionLaunch()
  const sessionData = initDataFromLaunch(sessionLaunch)
  if (sessionData && looksLikeInitData(sessionData) && !isDevMockInitData(sessionData)) {
    writeCache(sessionLaunch || '', sessionData)
  }
}

function restoreSessionLaunch(launch: string) {
  if (!launch.trim()) return
  writeStorage(sessionStorage, SESSION_KEY, JSON.stringify(launch))
}

function hashLooksLikeAuthCallback(hash: string): boolean {
  const raw = hash.replace(/^#/, '')
  if (!raw) return false
  const params = new URLSearchParams(raw)
  return params.has('access_token') || params.has('refresh_token') || params.has('code') || params.has('error')
}

/** Вернуть launch-параметры в hash, чтобы reload WebView не терял initData. */
export function persistLaunchParamsInUrl() {
  if (!import.meta.client) return
  try {
    if (hashLooksLikeAuthCallback(window.location.hash)) return
    const urlLaunch = currentUrlLaunchQuery()
    if (initDataFromLaunch(urlLaunch)) return

    const cached = readCache()
    const launch = cached?.launch?.trim()
    if (!launch || !initDataFromLaunch(launch)) return
    if (!canRestoreCachedLaunch() && !hasTelegramTransport()) return

    const next = `${window.location.pathname}${window.location.search}#${launch}`
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` === next) return
    history.replaceState(history.state, '', next)
  } catch {
    // ignore
  }
}

/**
 * До init SDK: сохранить свежие launch-параметры и вернуть их,
 * если WebView поднялся после сворачивания без hash и sessionStorage.
 */
export function prepareTelegramLaunchParams() {
  if (!import.meta.client) return

  rememberFromLiveSources()

  const live =
    initDataFromLaunch(currentUrlLaunchQuery())
    || readWebAppInitData()
    || initDataFromLaunch(readSessionLaunch())
    || initDataFromLaunch(navigationLaunchQuery())

  if (live && looksLikeInitData(live)) {
    rememberFromLiveSources()
    persistLaunchParamsInUrl()
    return
  }

  if (!canRestoreCachedLaunch()) return
  const cached = readCache()
  if (!cached) return

  if (cached.launch) restoreSessionLaunch(cached.launch)
  persistLaunchParamsInUrl()
}

function pickNewest(candidates: Array<string | undefined>): string | undefined {
  let best: string | undefined
  let bestDate = -1
  for (const candidate of candidates) {
    const raw = candidate?.trim()
    if (!raw || !looksLikeInitData(raw)) continue
    const date = authDateOf(raw)
    if (!best || date > bestDate) {
      best = raw
      bestDate = date
    }
  }
  return best
}

export function readTelegramInitDataRawWithSdk(retrieve?: () => string | undefined): string | undefined {
  if (!import.meta.client) return undefined

  prepareTelegramLaunchParams()

  const urlData = initDataFromLaunch(currentUrlLaunchQuery())
  const webApp = readWebAppInitData()
  const sessionData = initDataFromLaunch(readSessionLaunch())
  const navData = initDataFromLaunch(navigationLaunchQuery())

  let retrieved: string | undefined
  try {
    retrieved = retrieve?.() || undefined
  } catch {
    retrieved = undefined
  }

  const live = pickNewest([urlData, webApp, sessionData, navData, retrieved])
  if (live) {
    if (!isDevMockInitData(live)) {
      const launch = initDataFromLaunch(currentUrlLaunchQuery()) === live
        ? currentUrlLaunchQuery()
        : (readSessionLaunch() || readCache()?.launch || '')
      writeCache(launch, live)
    }
    return live
  }

  // Mock / неполная строка: вернуть то, что есть, чтобы dev-вход не сломался.
  const fallback = [urlData, webApp, retrieved, sessionData, navData]
    .map((item) => item?.trim())
    .find((item) => Boolean(item))
  if (fallback) return fallback

  const cached = canRestoreCachedLaunch() ? readCache()?.initData : undefined
  if (cached && looksLikeInitData(cached)) return cached
  return undefined
}

export async function waitForTelegramInitData(
  read: () => string | undefined,
  timeoutMs = 2400,
): Promise<string | undefined> {
  const started = Date.now()
  let delay = 40
  while (Date.now() - started < timeoutMs) {
    prepareTelegramLaunchParams()
    const raw = read()?.trim()
    if (raw) return raw
    await new Promise((resolve) => setTimeout(resolve, delay))
    delay = Math.min(Math.round(delay * 1.6), 280)
  }
  prepareTelegramLaunchParams()
  return read()?.trim() || undefined
}
