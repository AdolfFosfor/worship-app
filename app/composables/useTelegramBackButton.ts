import { backButton } from '@tma.js/sdk-vue'
import { popAppNavStack, resetAppNavStack } from '~/composables/useAppNavStack'
import { isAppNavRootPath, pathOnly } from '~/utils/appNavRoots'
import { safeInternalPath } from '~/utils/safeInternalPath'

function fallbackParent(path: string): string {
  if (path.startsWith('/songs/')) return '/songs'
  if (path.startsWith('/setlists/')) return '/setlists'
  if (path.startsWith('/repertoire/songs/')) return '/repertoire'
  if (path.startsWith('/repertoire')) return '/songs'
  if (path.startsWith('/account/') || path.startsWith('/members') || path.startsWith('/dev')) return '/account'
  return '/'
}

let backInFlight = false
let clickBound = false

/**
 * Единый «назад» для TMA BackButton и edge-swipe.
 * Стек в sessionStorage переживает PTR/reload; иначе — `from` / fallback-родитель.
 * Всегда `replace`, чтобы не плодить history в WebView.
 */
export function navigateAppBack() {
  if (backInFlight) return
  const route = useRoute()
  if (isAppNavRootPath(route.path)) return

  backInFlight = true
  useNavigationDirection().markPopNavigation()
  useHaptics().impact('soft')

  const from = safeInternalPath(route.query.from, '')
  const stacked = popAppNavStack()
  const stackedPath = stacked ? pathOnly(stacked) : ''

  let target: string
  let keepStack = false
  const editMatch = route.path.match(/^\/songs\/([^/]+)\/edit\/?$/)
  if (editMatch) {
    const songPath = `/songs/${editMatch[1]}`
    if (stacked && stackedPath.startsWith(songPath) && !stackedPath.includes('/edit')) {
      target = stacked
      keepStack = true
    } else {
      const query = new URLSearchParams()
      if (from) query.set('from', from)
      if (typeof route.query.key === 'string' && route.query.key) query.set('key', route.query.key)
      const qs = query.toString()
      target = qs ? `${songPath}?${qs}` : songPath
    }
  } else if (stacked && stackedPath !== route.path) {
    target = stacked
    keepStack = true
  } else {
    target = from && pathOnly(from) !== route.path ? from : fallbackParent(route.path)
  }

  // Сбрасываем стек на цель — иначе leftover deep-entry даёт луп A↔parent
  if (!keepStack) resetAppNavStack(target)
  void navigateTo(target, { replace: true }).finally(() => {
    backInFlight = false
  })
}

/**
 * Нативный Telegram BackButton: корневые вкладки → Close, внутренние экраны → Back.
 * Вызывать один раз из layout.
 */
export function useTelegramBackButton() {
  const route = useRoute()

  function sync() {
    try {
      if (!backButton.isSupported()) return
      if (!backButton.isMounted()) backButton.mount()
      if (!clickBound) {
        backButton.onClick(navigateAppBack)
        clickBound = true
      }
      // Явно hide/show: после reload SDK может восстановить прошлую видимость.
      if (isAppNavRootPath(route.path)) backButton.hide()
      else backButton.show()
    } catch {
      // вне TMA / старый клиент
    }
  }

  watch(() => route.fullPath, sync)
  onMounted(sync)
}
