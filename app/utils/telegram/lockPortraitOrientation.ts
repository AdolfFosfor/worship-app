import { postEvent, retrieveLaunchParams, supports } from '@tma.js/sdk-vue'

function isPortrait(): boolean {
  return window.matchMedia('(orientation: portrait)').matches || window.innerHeight >= window.innerWidth
}

function setTelegramLock(locked: boolean): boolean {
  try {
    if (!supports('web_app_toggle_orientation_lock', retrieveLaunchParams().tgWebAppVersion)) return false
    postEvent('web_app_toggle_orientation_lock', { locked })
    return true
  } catch {
    return false
  }
}

function lockViaScreenApi() {
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: OrientationLockType) => Promise<void>
    }
    // Нужен fullscreen / PWA — в обычном WebView часто недоступно.
    void orientation.lock?.('portrait').catch(() => undefined)
  } catch {
    // ignore
  }
}

/**
 * Фиксирует портретную ориентацию в Telegram (Bot API 8+) и по возможности через Screen Orientation API.
 * `lockOrientation` фиксирует текущий режим — вызываем только в portrait.
 */
export function lockPortraitOrientation(): () => void {
  let locked = false
  const listeners = new AbortController()

  const tryLock = () => {
    if (listeners.signal.aborted || locked || !isPortrait()) return
    locked = setTelegramLock(true)
    lockViaScreenApi()
  }
  const onOrient = () => {
    if (!locked) window.setTimeout(tryLock, 120)
  }

  tryLock()
  const opts = { signal: listeners.signal }
  window.addEventListener('orientationchange', onOrient, opts)
  window.visualViewport?.addEventListener('resize', onOrient, opts)

  return () => {
    listeners.abort()
    if (locked) setTelegramLock(false)
  }
}
