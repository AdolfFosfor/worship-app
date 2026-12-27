import { prefersReducedMotion, shellScroller } from '~/utils/dom'

/**
 * Скролл живёт в layout main, не в page — KeepAlive страницы сам его не хранит.
 * Пишем scrollTop по fullPath при уходе / на scroll, восстанавливаем при входе (в т.ч. back).
 */

/** Корневые вкладки: при обычном переходе (не back) всегда наверх. /songs исключён. */
const ROOT_TAB_PATHS = new Set(['/', '/setlists', '/account'])

export function useShellScrollPositions() {
  return useState<Record<string, number>>('app-shell-scroll', () => ({}))
}

export function useShellScrollRestoreTick() {
  return useState('app-shell-scroll-restore-tick', () => 0)
}

/** Страницы после async-load могут дернуть повторный restore. */
export function requestShellScrollRestore() {
  useShellScrollRestoreTick().value += 1
}

function clampY(el: HTMLElement, y: number) {
  const max = Math.max(0, el.scrollHeight - el.clientHeight)
  return Math.max(0, Math.min(Math.round(y), max))
}

/** Повторный тап по активной вкладке — наверх. */
export function scrollShellToTop(path: string) {
  const positions = useShellScrollPositions()
  positions.value[path] = 0
  positions.value[useRoute().fullPath] = 0
  shellScroller()?.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

/** Якорь в `.app-shell__content` с записью в память скролла, чтобы restore его не перебил. */
export function scrollShellToId(id: string, behavior: ScrollBehavior) {
  const target = document.getElementById(id)
  const scroller = shellScroller()
  if (!target || !scroller) return

  const marginTop = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0
  const y = clampY(
    scroller,
    target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - marginTop,
  )
  useShellScrollPositions().value[useRoute().fullPath] = y
  scroller.scrollTo({ top: y, behavior })
}

export function useShellScrollMemory(scrollRef: Ref<HTMLElement | null>) {
  const route = useRoute()
  const { isPopNavigation } = useNavigationDirection()
  const positions = useShellScrollPositions()

  /** Не писать scrollTop в кэш, пока чиним позицию после смены роута */
  let restoring = false
  let restoreToken = 0
  let timers: number[] = []

  function clearTimers() {
    for (const id of timers) window.clearTimeout(id)
    timers = []
  }

  function apply(path: string) {
    const el = scrollRef.value
    if (!el) return
    const y = clampY(el, positions.value[path] ?? 0)
    if (el.scrollTop !== y) el.scrollTop = y
  }

  function save(path: string) {
    const el = scrollRef.value
    if (el && !restoring) positions.value[path] = clampY(el, el.scrollTop)
  }

  function restore(path: string) {
    if (!scrollRef.value) return
    clearTimers()
    const token = ++restoreToken
    restoring = true
    const run = () => {
      if (token === restoreToken) apply(path)
    }

    run()
    void nextTick(() => {
      run()
      requestAnimationFrame(() => {
        run()
        requestAnimationFrame(() => {
          if (token !== restoreToken) return
          run()
          // iOS/TMA: высота контента и momentum догоняют позже
          timers = [
            window.setTimeout(run, 48),
            window.setTimeout(() => {
              run()
              restoring = false
            }, 120),
            window.setTimeout(() => {
              run()
              restoring = false
            }, 280),
          ]
        })
      })
    })
  }

  useEventListener(scrollRef, 'scroll', () => save(route.fullPath), { passive: true })

  const stopGuard = useRouter().beforeEach((to, from) => {
    if (from.fullPath !== to.fullPath) save(from.fullPath)

    // Тап по вкладке / обычный push на корень — наверх; главная — всегда
    const toRoot = ROOT_TAB_PATHS.has(to.path) && to.fullPath === to.path
    if (toRoot && (!isPopNavigation.value || to.path === '/')) positions.value[to.fullPath] = 0

    // Синхронно до paint — иначе длинный scrollTop мигает на короткой странице
    if (scrollRef.value) {
      restoring = true
      apply(to.fullPath)
    }
  })

  watch(() => route.fullPath, restore)
  watch(useShellScrollRestoreTick(), () => restore(route.fullPath))
  onMounted(() => restore(route.fullPath))
  onBeforeUnmount(() => {
    stopGuard()
    restoreToken++
    clearTimers()
  })
}
