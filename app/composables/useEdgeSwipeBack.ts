/**
 * iOS-like edge-swipe назад: контент уезжает вправо с сопротивлением,
 * снизу параллакс «предыдущего» экрана.
 * На ПК: трекпад (deltaX) и Shift+колёсико мыши как горизонтальный жест.
 */

import { isAppNavRootPath } from '~/utils/appNavRoots'
import { isEditableTarget, prefersReducedMotion, wheelScale } from '~/utils/dom'
import { hasUiInteractionLock } from '~/utils/uiInteractionLocks'

const EDGE_PX = 24
const COMMIT_PX = 72
const COMMIT_RATIO = 0.22
const FLICK_VELOCITY = 0.55 // px/ms
const WHEEL_IDLE_MS = 90
const WHEEL_START_PX = 6
const WHEEL_FLICK = 1.05
const MAX_DRAG_RATIO = 0.96
const UNDERLAY_PARALLAX = 0.22
const SETTLE_MS = 320
const COMMIT_MS = 280
const EASE_OUT = 'cubic-bezier(0.32, 0.72, 0, 1)'

/** Горизонтальные скроллеры / свайп-строки — жест «назад» не перехватывает. */
const HORIZONTAL_REGION = '.swipe-delete, .month-bars--scroll, .app-chip-row, [data-playlist-swipe-nav]'

function isIgnoredTarget(target: EventTarget | null): boolean {
  return isEditableTarget(target) || (target instanceof Element && Boolean(target.closest(HORIZONTAL_REGION)))
}

/** Сопротивление: сначала почти 1:1, ближе к краю — тяжелее. */
function resist(dx: number, width: number): number {
  const max = width * MAX_DRAG_RATIO
  const t = Math.min(1, Math.max(0, dx) / max)
  return max * (1 - (1 - t) ** 1.45)
}

export function useEdgeSwipeBack(shellRef: Ref<HTMLElement | null>) {
  const route = useRoute()
  const swiping = ref(false)
  const progressing = ref(false)
  /** Фуллскрин аккордов — листание сет-листа, не «назад» */
  const stageFullscreen = useStageFullscreen()
  const canSwipeBack = computed(
    () => !isAppNavRootPath(route.path) && !route.path.endsWith('/edit') && !stageFullscreen.value,
  )

  const listeners = new AbortController()
  let cleanup: (() => void) | null = null

  onMounted(() => {
    const shell = shellRef.value
    const layer = shell?.querySelector<HTMLElement>('.app-shell__swipe-layer')
    const underlay = shell?.querySelector<HTMLElement>('.app-shell__swipe-underlay')
    const shade = shell?.querySelector<HTMLElement>('.app-shell__swipe-shade')
    if (!shell || !layer || !underlay || !shade) return

    let active = false
    let tracking = false
    let settling = false
    let offset = 0
    let startX = 0
    let startY = 0
    let lastX = 0
    let lastT = 0
    let velocity = 0
    let raf = 0
    let settleTimer = 0
    let wheelTracking = false
    let wheelVelocity = 0
    let lastWheelT = 0
    let wheelIdleTimer = 0

    const widthOf = () => shell.clientWidth || window.innerWidth

    const cancelPaint = () => {
      cancelAnimationFrame(raf)
      raf = 0
    }

    const paint = (x: number, durationMs = 0) => {
      const width = widthOf()
      const progress = Math.min(1, x / Math.max(width * MAX_DRAG_RATIO, 1))
      const shown = x > 0.5
      const transition = (...props: string[]) =>
        durationMs ? props.map((p) => `${p} ${durationMs}ms ${EASE_OUT}`).join(', ') : 'none'

      layer.style.transition = transition('transform', 'box-shadow')
      layer.style.transform = shown ? `translate3d(${x}px, 0, 0)` : ''
      layer.style.boxShadow = shown
        ? `${-10 - progress * 8}px 0 ${28 + progress * 20}px color-mix(in srgb, #000 ${14 + progress * 16}%, transparent)`
        : ''
      layer.style.borderRadius = x > 8 ? '0 12px 12px 0' : ''

      underlay.style.transition = transition('transform', 'opacity')
      underlay.style.opacity = shown ? '1' : '0'
      underlay.style.transform = shown
        ? `translate3d(${-width * UNDERLAY_PARALLAX * (1 - progress)}px, 0, 0) scale(${0.94 + progress * 0.06})`
        : ''

      shade.style.transition = transition('opacity')
      shade.style.opacity = shown ? String(0.18 - progress * 0.06) : '0'
    }

    const schedulePaint = () => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        paint(offset)
      })
    }

    const beginDrag = () => {
      swiping.value = true
      progressing.value = true
      window.clearTimeout(settleTimer)
      layer.style.transition = 'none'
      underlay.style.transition = 'none'
      shade.style.transition = 'none'
    }

    const stopGesture = () => {
      active = false
      tracking = false
      wheelTracking = false
      wheelVelocity = 0
      window.clearTimeout(wheelIdleTimer)
      window.clearTimeout(settleTimer)
      cancelPaint()
    }

    const hardReset = () => {
      offset = 0
      paint(0)
      settling = false
      swiping.value = false
      progressing.value = false
    }

    const beginSettle = () => {
      settling = true
      swiping.value = false
      progressing.value = true
    }

    const reset = (animate: boolean) => {
      stopGesture()
      if (!animate || prefersReducedMotion() || offset < 1) {
        hardReset()
        return
      }
      beginSettle()
      paint(0, SETTLE_MS)
      offset = 0
      settleTimer = window.setTimeout(hardReset, SETTLE_MS + 20)
    }

    const commitBack = () => {
      stopGesture()
      const width = widthOf()
      const remaining = Math.max(0, width - offset)
      const duration = prefersReducedMotion()
        ? 0
        : Math.max(160, Math.min(COMMIT_MS, (remaining / Math.max(velocity * 1000, 900)) * 1000))
      beginSettle()

      const finish = () => {
        // Прячем слой на кадр смены роута — иначе старая страница мелькает по центру.
        layer.style.visibility = 'hidden'
        hardReset()
        navigateAppBack()
        requestAnimationFrame(() => {
          layer.style.visibility = ''
        })
      }

      if (duration <= 0) {
        finish()
        return
      }
      paint(width, duration)
      offset = width
      settleTimer = window.setTimeout(finish, duration + 16)
    }

    const settleGesture = (flick: number) => {
      if (offset >= Math.max(COMMIT_PX, widthOf() * COMMIT_RATIO) || flick >= FLICK_VELOCITY) commitBack()
      else reset(true)
    }

    const canStart = (target: EventTarget | null) =>
      canSwipeBack.value && !settling && !hasUiInteractionLock() && !isIgnoredTarget(target)

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!touch || event.touches.length !== 1 || wheelTracking || !canStart(event.target)) return
      if (touch.clientX - shell.getBoundingClientRect().left > EDGE_PX) return
      active = true
      tracking = false
      startX = lastX = touch.clientX
      startY = touch.clientY
      lastT = event.timeStamp
      velocity = 0
    }

    const onMove = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!active || !touch || event.touches.length !== 1) return
      // Drag аккорда / chart стартовал после touchstart у края — гасим свайп
      if (hasUiInteractionLock()) {
        reset(false)
        return
      }

      const dx = touch.clientX - startX
      const dy = touch.clientY - startY
      if (!tracking) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (Math.abs(dy) > Math.abs(dx) || dx < 0) {
          active = false
          return
        }
        tracking = true
        beginDrag()
      }

      event.preventDefault()
      velocity = (touch.clientX - lastX) / Math.max(1, event.timeStamp - lastT)
      lastX = touch.clientX
      lastT = event.timeStamp
      offset = resist(dx, widthOf())
      schedulePaint()
    }

    const onEnd = () => {
      if (!active) return
      if (tracking) settleGesture(velocity)
      else reset(false)
    }

    const onCancel = () => {
      if (!settling) reset(true)
    }

    const onWheel = (event: WheelEvent) => {
      if (active || event.ctrlKey || !canStart(event.target)) return

      const scale = wheelScale(event, widthOf())
      const rawX = event.deltaX * scale
      const rawY = event.deltaY * scale

      // Shift+колёсико = горизонтальный жест. Трекпад: палец вправо → deltaX < 0.
      const pull = event.shiftKey ? (Math.abs(rawX) >= Math.abs(rawY) ? rawX : rawY) : -rawX
      const absX = Math.abs(pull)
      const absY = event.shiftKey ? 0 : Math.abs(rawY)

      if (!wheelTracking) {
        if (absX < WHEEL_START_PX || absY > absX * 1.25 || pull <= 0) return
        wheelTracking = true
        lastWheelT = event.timeStamp
        beginDrag()
      } else if (!event.shiftKey && absY > absX * 1.6 && offset < COMMIT_PX * 0.35) {
        reset(true)
        return
      }

      event.preventDefault()
      event.stopPropagation()

      wheelVelocity = pull / Math.max(1, event.timeStamp - lastWheelT)
      lastWheelT = event.timeStamp
      offset = resist(offset + pull, widthOf())
      schedulePaint()

      window.clearTimeout(wheelIdleTimer)
      wheelIdleTimer = window.setTimeout(() => {
        settleGesture(wheelVelocity >= WHEEL_FLICK ? FLICK_VELOCITY : wheelVelocity)
      }, WHEEL_IDLE_MS)
    }

    watch(() => route.fullPath, () => {
      stopGesture()
      hardReset()
    })

    const signal = listeners.signal
    shell.addEventListener('touchstart', onStart, { passive: true, signal })
    shell.addEventListener('touchmove', onMove, { passive: false, signal })
    shell.addEventListener('touchend', onEnd, { signal })
    shell.addEventListener('touchcancel', onCancel, { signal })
    // capture: жест «назад» работает и над списками
    shell.addEventListener('wheel', onWheel, { passive: false, capture: true, signal })

    cleanup = stopGesture
  })

  onUnmounted(() => {
    listeners.abort()
    cleanup?.()
  })

  return { swiping, progressing }
}
