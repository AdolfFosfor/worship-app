/**
 * Горизонтальное листание песен сет-листа (как в fullscreen chord stage).
 * Вертикаль отдаём скроллу; кнопки/ссылки не перехватываем.
 */

import type { MaybeRefOrGetter } from 'vue'

const SWIPE_MIN = 48
const WHEEL_STEP = 80
/** Зона edge-swipe-back — не стартуем playlist-свайп с левого края */
const EDGE_RESERVE_PX = 24

function isUiControlTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    Boolean(target.closest('button, a, input, textarea, select, [contenteditable="true"]'))
  )
}

export function usePlaylistSwipeNav(options: {
  enabled: MaybeRefOrGetter<boolean>
  onPrev: () => void
  onNext: () => void
  /**
   * true — не резервировать левый край под edge-swipe-back
   * (fullscreen / data-no-edge-swipe уже гасит shell).
   */
  ignoreEdgeReserve?: MaybeRefOrGetter<boolean>
}) {
  let touchX = 0
  let touchY = 0
  let touchActive = false
  /** Захватили горизонтальный жест — не отдаём скроллу */
  let touchLockedH = false
  let wheelAcc = 0
  let wheelResetTimer = 0

  function isEnabled() {
    return Boolean(toValue(options.enabled))
  }

  function reserveEdge() {
    return !toValue(options.ignoreEdgeReserve)
  }

  function onTouchStart(event: TouchEvent) {
    if (!isEnabled()) return
    if (isUiControlTarget(event.target)) {
      touchActive = false
      touchLockedH = false
      return
    }
    const t0 = event.touches[0]
    if (!t0) return
    if (reserveEdge() && t0.clientX < EDGE_RESERVE_PX) return

    touchActive = true
    touchLockedH = false
    touchX = t0.clientX
    touchY = t0.clientY
  }

  function onTouchMove(event: TouchEvent) {
    if (!touchActive || !isEnabled()) return
    const t0 = event.touches[0]
    if (!t0) return
    const dx = t0.clientX - touchX
    const dy = t0.clientY - touchY
    if (!touchLockedH) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
      if (Math.abs(dx) >= Math.abs(dy)) {
        touchLockedH = true
      } else {
        touchActive = false
        return
      }
    }
    event.preventDefault()
  }

  function onTouchEnd(event: TouchEvent) {
    if (!touchActive || !isEnabled()) return
    touchActive = false
    const wasLocked = touchLockedH
    touchLockedH = false
    const t0 = event.changedTouches[0]
    if (!t0) return
    const dx = t0.clientX - touchX
    const dy = t0.clientY - touchY
    if (Math.abs(dx) < SWIPE_MIN) return
    if (!wasLocked && Math.abs(dx) < Math.abs(dy)) return
    // ← следующий, → предыдущий
    if (dx < 0) options.onNext()
    else options.onPrev()
  }

  function onWheel(event: WheelEvent) {
    if (!isEnabled()) return

    const horizontal =
      Math.abs(event.deltaX) > Math.abs(event.deltaY) * 0.85 ||
      (event.shiftKey && Math.abs(event.deltaY) > 0)
    if (!horizontal) return

    const delta =
      event.shiftKey && Math.abs(event.deltaX) < 1 ? event.deltaY : event.deltaX
    wheelAcc += delta
    window.clearTimeout(wheelResetTimer)
    wheelResetTimer = window.setTimeout(() => {
      wheelAcc = 0
    }, 120)
    if (Math.abs(wheelAcc) < WHEEL_STEP) return
    event.preventDefault()
    // natural scroll: палец влево → deltaX > 0 → next
    if (wheelAcc > 0) options.onNext()
    else options.onPrev()
    wheelAcc = 0
  }

  function resetGesture() {
    touchActive = false
    touchLockedH = false
    wheelAcc = 0
    window.clearTimeout(wheelResetTimer)
  }

  onBeforeUnmount(() => {
    window.clearTimeout(wheelResetTimer)
  })

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onWheel,
    resetGesture,
  }
}
