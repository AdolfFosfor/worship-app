/**
 * Pull-to-refresh на главном скролле shell.
 * Мягкий refetch (не reloadNuxtApp).
 * Transform пишем в DOM напрямую — без Vue-реактивности на каждый touchmove (длинные списки).
 */

import { wheelScale } from '~/utils/dom'
import { hasShellGestureLock } from '~/utils/uiInteractionLocks'
import { runAppPullRefresh } from '~/composables/useAppPullRefresh'

const THRESHOLD = 68
const MAX_PULL = 112
const AXIS_LOCK = 12
/** Пока палец не ушёл вниз заметно — не трогаем scroll / preventDefault */
const ENGAGE_DY = 28
const EDGE_GUARD = 22
const PTR_CLASS = 'app-shell__content--ptr'
/* Не .swipe-delete: вертикальный PTR с карточки должен работать */
const BLOCKED_TARGET = '[data-haptic-drag], .chart-editor, input, textarea, select, [contenteditable="true"]'

function rubber(dy: number): number {
  if (dy <= 0) return 0
  return dy <= MAX_PULL ? dy : MAX_PULL + (dy - MAX_PULL) * 0.22
}

export function usePullToRefresh(scrollRef: Ref<HTMLElement | null>) {
  const haptics = useHaptics()
  const pull = ref(0)
  const refreshing = ref(false)
  const armed = ref(false)

  let startX = 0
  let startY = 0
  let tracking = false
  let engaged = false
  let dragging = false
  let activeTouch = false
  let wheelArmed = false
  let wheelIdle = 0
  let pullPx = 0
  let raf = 0

  function paint(transition: boolean) {
    pull.value = pullPx
    const el = scrollRef.value
    if (!el) return
    const y = refreshing.value ? Math.min(pullPx, THRESHOLD) : pullPx
    el.style.transform = `translate3d(0, ${y > 0.5 ? y : 0}px, 0)`
    el.style.transition = transition ? 'transform 220ms var(--app-ease, ease)' : 'none'
  }

  function setPullNow(next: number, transition = true) {
    pullPx = Math.max(0, next)
    cancelAnimationFrame(raf)
    raf = 0
    paint(transition)
  }

  function setPull(next: number) {
    pullPx = Math.max(0, next)
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      paint(false)
    })
  }

  function updateArmed() {
    const next = pullPx >= THRESHOLD
    if (next && !armed.value) haptics.tick()
    armed.value = next
  }

  function engage(el: HTMLElement) {
    dragging = true
    el.classList.add(PTR_CLASS)
  }

  function release() {
    tracking = false
    engaged = false
    dragging = false
    armed.value = false
    scrollRef.value?.classList.remove(PTR_CLASS)
  }

  function resetPull() {
    release()
    activeTouch = false
    wheelArmed = false
    if (!refreshing.value) setPullNow(0)
  }

  async function commitRefresh() {
    refreshing.value = true
    setPullNow(THRESHOLD)
    haptics.impact('medium')
    try {
      await runAppPullRefresh()
    } finally {
      refreshing.value = false
      resetPull()
    }
  }

  function end() {
    if (!tracking && !dragging) return
    release()
    if (pullPx >= THRESHOLD && !refreshing.value && !hasShellGestureLock()) void commitRefresh()
    else setPullNow(0)
  }

  function onTouchStart(e: TouchEvent) {
    const t = e.touches[0]
    if (!t || e.touches.length !== 1) return
    activeTouch = true
    const el = scrollRef.value
    if (!el || refreshing.value || hasShellGestureLock() || el.scrollTop > 1 || t.clientX < EDGE_GUARD) return
    if (e.target instanceof Element && e.target.closest(BLOCKED_TARGET)) return
    tracking = true
    engaged = false
    startX = t.clientX
    startY = t.clientY
  }

  function onTouchMove(e: TouchEvent) {
    const t = e.touches[0]
    if (!activeTouch || !t || e.touches.length !== 1) {
      resetPull()
      return
    }
    if (!tracking || refreshing.value) return
    if (hasShellGestureLock()) {
      resetPull()
      return
    }
    const dx = t.clientX - startX
    const dy = t.clientY - startY

    if (!engaged) {
      if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return
      // Горизонталь → свайп карточки / edge-back; PTR не претендует
      if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
        tracking = false
        return
      }
      if (dy < ENGAGE_DY) return
      const el = scrollRef.value
      if (!el || el.scrollTop > 1) {
        tracking = false
        return
      }
      engaged = true
      engage(el)
    }

    // Во время PTR горизонтальный увод — отдаём жест
    if (Math.abs(dx) > Math.abs(dy) * 0.9 && pullPx < THRESHOLD * 0.45) {
      resetPull()
      return
    }

    const next = rubber(dy - ENGAGE_DY * 0.35)
    setPull(next)
    dragging = next > 0
    updateArmed()
    if (next > 2) e.preventDefault()
  }

  function onTouchEnd() {
    if (!activeTouch) return
    activeTouch = false
    end()
  }

  function onTouchCancel() {
    activeTouch = false
    if (refreshing.value) {
      dragging = false
      setPullNow(THRESHOLD, false)
      return
    }
    resetPull()
  }

  function onWheel(e: WheelEvent) {
    if (refreshing.value || e.ctrlKey || activeTouch) return
    const el = scrollRef.value
    if (!el || el.scrollTop > 1 || hasShellGestureLock()) {
      if (wheelArmed || dragging) resetPull()
      return
    }

    const dy = e.deltaY * wheelScale(e, 400)
    if (dy >= 0 && !wheelArmed) return
    const pullDelta = Math.max(0, -dy)
    if (!wheelArmed) {
      if (pullDelta < 8) return
      wheelArmed = true
      engage(el)
    }

    e.preventDefault()
    setPullNow(rubber(pullPx + pullDelta * 0.55), false)
    updateArmed()

    window.clearTimeout(wheelIdle)
    wheelIdle = window.setTimeout(() => {
      wheelArmed = false
      end()
    }, 100)
  }

  useEventListener(scrollRef, 'touchstart', onTouchStart, { passive: true })
  useEventListener(scrollRef, 'touchmove', onTouchMove, { passive: false })
  useEventListener(scrollRef, 'touchend', onTouchEnd)
  useEventListener(scrollRef, 'touchcancel', onTouchCancel)
  useEventListener(scrollRef, 'wheel', onWheel, { passive: false })

  onBeforeUnmount(() => {
    window.clearTimeout(wheelIdle)
    cancelAnimationFrame(raf)
  })

  return reactive({
    progress: computed(() => Math.min(1, pull.value / THRESHOLD)),
    visible: computed(() => pull.value > 2 || refreshing.value),
    refreshing,
    armed,
  })
}
