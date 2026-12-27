import { miniApp, retrieveLaunchParams, swipeBehavior, themeParams, viewport } from '@tma.js/sdk-vue'

function attempt<T>(run: () => T): T | undefined {
  try {
    return run()
  } catch {
    return undefined
  }
}

const toggleRoot = (cls: string, on: boolean) => document.documentElement.classList.toggle(cls, on)
const syncDarkClass = (isDark: boolean) => toggleRoot('app-dark', isDark)

/** Запрещает сворачивание / закрытие Mini App вертикальным свайпом (Bot API 7.7+). */
function disableVerticalSwipes() {
  attempt(() => {
    if (!swipeBehavior.isSupported()) return
    if (!swipeBehavior.isMounted()) swipeBehavior.mount()
    swipeBehavior.disableVertical()
  })
}

function applyChromeColors() {
  // В fullscreen Telegram использует header color для контраста status bar.
  for (const setter of [miniApp.setHeaderColor, miniApp.setBgColor, miniApp.setBottomBarColor]) {
    attempt(() => {
      if (setter.isAvailable()) setter('bg_color')
    })
  }
}

async function enterMobileFullscreen() {
  try {
    const platform = String(retrieveLaunchParams().tgWebAppPlatform || '').toLowerCase()
    if (platform !== 'ios' && !platform.startsWith('android')) return
    if (viewport.requestFullscreen.isSupported() && viewport.requestFullscreen.isAvailable()) await viewport.requestFullscreen()
  } catch {
    // Старые клиенты / отказ пользователя / desktop WebView.
  }
}

/**
 * Mount Telegram theme params, bind CSS vars, sync `.app-dark`,
 * expand + fullscreen viewport on mobile.
 * Fullscreen: `--tg-viewport-*-safe-area-inset-*` drive `--app-safe-*` paddings.
 */
export function applyTelegramTheme(): () => void {
  try {
    themeParams.mount()
  } catch {
    // Theme params unavailable — keep CSS fallbacks.
    return () => undefined
  }

  const disposers: Array<(() => void) | undefined> = [attempt(() => themeParams.bindCssVars())]
  syncDarkClass(themeParams.isDark())
  disposers.push(themeParams.isDark.sub(syncDarkClass))

  attempt(() => {
    miniApp.mount()
    miniApp.ready()
    applyChromeColors()
  })

  void (async () => {
    try {
      await viewport.mount()
      viewport.expand()
      disposers.push(attempt(() => viewport.bindCssVars()))
      attempt(() => {
        toggleRoot('app-fullscreen', viewport.isFullscreen())
        disposers.push(viewport.isFullscreen.sub((isFs) => {
          toggleRoot('app-fullscreen', isFs)
          // После смены fullscreen клиент иногда сбрасывает swipe behavior
          disableVerticalSwipes()
        }))
      })
      await enterMobileFullscreen()
      applyChromeColors()
    } catch {
      // Viewport APIs optional in mock / older clients.
    }
    disableVerticalSwipes()
  })()

  return () => {
    for (const dispose of disposers) dispose?.()
    toggleRoot('app-fullscreen', false)
    for (const api of [swipeBehavior, themeParams, viewport, miniApp]) {
      attempt(() => (api as { unmount?: () => void }).unmount?.())
    }
  }
}
