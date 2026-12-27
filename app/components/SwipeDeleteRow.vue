<script lang="ts">
/** Одновременно открыта только одна swipe-панель. */
</script>

<script setup lang="ts">
import { wheelScale } from '~/utils/dom'
import { icons, type AppIconName } from '~/utils/icons'
const openSwipeClosers = new Set<() => void>()

const EDGE_GUARD = 22
const AXIS_LOCK = 8
const THRESHOLD = 64
const WHEEL_START = 6
const WHEEL_IDLE_MS = 90
const OPEN_PX = 32
const FLICK_VELOCITY = 0.38
const CLOSE_DRAG_PX = 26
const ACTION_BTN_WIDTH = 96
const ACTION_GAP = 6
const ACTION_PAD = 6
/** Ширина видимой кнопки, пока модалка открыта (иконка + подпись + паддинг) */
const PEEK_WIDTH = 108
/** Force-commit mid-drag только на почти полном уводе. */
const FORCE_COMMIT_RATIO = 0.9

function railWidth(count: number) {
  if (!count) return 0
  return ACTION_PAD * 2 + count * ACTION_BTN_WIDTH + (count - 1) * ACTION_GAP
}

export type SwipeAction = {
  id: string
  label: string
  icon: AppIconName
  tone: 'danger' | 'accent'
}

/**
 * Горизонтальный свайп:
 * - влево (end) → удаление или панель кнопок (endActions, как в Telegram)
 * - вправо (start) → добавить в сет-лист
 * ПК: wheel / Shift+колёсико над строкой.
 * Мобилка: non-passive touchmove, иначе браузер скроллит и рвёт жест.
 */
const props = withDefaults(
  defineProps<{
    disabled?: boolean
    /** Свайп влево → end (удаление). Игнор., если заданы endActions. */
    endEnabled?: boolean
    /** Свайп вправо → start */
    startEnabled?: boolean
    /** Несколько кнопок справа: свайп открывает панель, действие по тапу. */
    endActions?: SwipeAction[]
    /** Держать peek (кнопка под карточкой), пока открыта модалка. */
    held?: boolean
  }>(),
  {
    disabled: false,
    endEnabled: true,
    startEnabled: false,
    endActions: () => [],
    held: false,
  },
)

const emit = defineEmits<{
  end: []
  start: []
  action: [id: string]
}>()

const { t } = useAppLocale()
const haptics = useHaptics()

/** >0 влево (удаление), <0 вправо (start) */
const offset = ref(0)
const dragging = ref(false)
const open = ref(false)
const startOpen = ref(false)
const startFullArmed = ref(false)
const endFullArmed = ref(false)
const contentEl = ref<HTMLElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)
let settling = false
let outsideAbort: AbortController | null = null
let suppressAbort: AbortController | null = null
let outsideTouchX = 0
let outsideTouchY = 0

let startX = 0
let startY = 0
let gestureOriginOffset = 0
let lastMoveX = 0
let lastMoveAt = 0
let velocityX = 0
let tracking = false
let axisLocked = false
let armed: 'end' | 'start' | null = null
let moved = false
/** Уже сработали end/start в этом жесте (в т.ч. mid-drag force-commit) */
let gestureLocked = false
let activePointerId: number | null = null
let wheelTracking = false
let wheelIdleTimer: ReturnType<typeof setTimeout> | undefined
let settleTimer: ReturnType<typeof setTimeout> | undefined
let closeTimer: ReturnType<typeof setTimeout> | undefined

const revealMode = computed(() => props.endActions.length > 0)
const endSideEnabled = computed(() => revealMode.value || props.endEnabled)
const endRailWidth = computed(() =>
  railWidth(revealMode.value ? props.endActions.length : endSideEnabled.value ? 1 : 0),
)
const startRailWidth = computed(() => railWidth(props.startEnabled ? 1 : 0))
const snapThreshold = computed(() =>
  revealMode.value && offset.value >= 0 ? Math.min(THRESHOLD, endRailWidth.value * 0.45) : THRESHOLD,
)

const contentStyle = computed(() => ({
  transform: offset.value ? `translate3d(${-offset.value}px, 0, 0)` : undefined,
  transition: dragging.value ? 'none' : 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
}))

const swipeProgress = computed(() => {
  const span = offset.value < 0 ? startRailWidth.value : endRailWidth.value
  return span ? Math.min(1, Math.abs(offset.value) / span) : 0
})

function rowWidth() {
  return contentEl.value?.offsetWidth ?? 320
}

function longSwipePx(rail: number, width = rowWidth()) {
  return Math.max(rail + 40, Math.round(width * 0.55))
}

function clearMotionTimers() {
  clearTimeout(settleTimer)
  clearTimeout(closeTimer)
}

function clearFullArmed() {
  startFullArmed.value = false
  endFullArmed.value = false
}

function finishSettling(delay: number) {
  closeTimer = setTimeout(() => {
    settling = false
    clearFullArmed()
    gestureLocked = false
  }, delay)
}

function afterCommitMotion(run: () => void) {
  settling = true
  dragging.value = false
  settleTimer = setTimeout(() => {
    run()
    finishSettling(360)
  }, 200)
}

function stopGesture() {
  tracking = false
  axisLocked = false
  armed = null
  activePointerId = null
  wheelTracking = false
  clearTimeout(wheelIdleTimer)
  dragging.value = false
}

function closePanels() {
  open.value = false
  startOpen.value = false
  clearFullArmed()
  offset.value = 0
  stopOutsideListen()
}

/** Плавный возврат после закрытия модалки */
function releasePeek() {
  stopGesture()
  gestureLocked = false
  closePanels()
}

function reset() {
  clearMotionTimers()
  stopGesture()
  moved = false
  gestureLocked = false
  settling = false
  open.value = false
  startOpen.value = false
  offset.value = 0
  stopOutsideListen()
  closeTimer = setTimeout(clearFullArmed, 340)
}

function canDismiss() {
  return !props.held && (open.value || startOpen.value)
}

function closeFromOutside() {
  if (canDismiss()) reset()
}

function isInsideOpenRow(target: EventTarget | null) {
  return target instanceof Node && Boolean(rootEl.value?.contains(target))
}

function clearOutsideClickSuppress() {
  suppressAbort?.abort()
  suppressAbort = null
}

function armOutsideClickSuppress() {
  clearOutsideClickSuppress()
  const abort = new AbortController()
  suppressAbort = abort
  const opts = { capture: true, signal: abort.signal }
  document.addEventListener(
    'click',
    (e) => {
      clearOutsideClickSuppress()
      e.preventDefault()
      e.stopPropagation()
    },
    opts,
  )
  queueMicrotask(() => {
    if (!abort.signal.aborted) document.addEventListener('pointerdown', clearOutsideClickSuppress, opts)
  })
}

function stopOutsideListen() {
  if (!outsideAbort) return
  outsideAbort.abort()
  outsideAbort = null
  openSwipeClosers.delete(closeFromOutside)
}

function startOutsideListen() {
  for (const close of [...openSwipeClosers]) {
    if (close !== closeFromOutside) close()
  }
  openSwipeClosers.add(closeFromOutside)
  if (outsideAbort) return
  outsideAbort = new AbortController()
  const opts = { capture: true, signal: outsideAbort.signal }
  const on = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) => {
    document.addEventListener(
      type,
      (e) => {
        if (canDismiss()) fn(e)
      },
      opts,
    )
  }

  const dismissOutside = (target: EventTarget | null) => {
    if (isInsideOpenRow(target)) return
    closeFromOutside()
    armOutsideClickSuppress()
  }

  on('pointerdown', (e) => dismissOutside(e.target))
  on('touchstart', (e) => {
    const touch = e.touches[0]
    if (touch) {
      outsideTouchX = touch.clientX
      outsideTouchY = touch.clientY
    }
    dismissOutside(e.target)
  })
  on('touchmove', (e) => {
    if (!isInsideOpenRow(e.target)) return closeFromOutside()
    const touch = e.touches[0]
    if (!touch) return
    const dx = touch.clientX - outsideTouchX
    const dy = touch.clientY - outsideTouchY
    if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) closeFromOutside()
  })
  on('wheel', (e) => {
    const horizontal = e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)
    if (!(isInsideOpenRow(e.target) && horizontal)) closeFromOutside()
  })
  on('scroll', closeFromOutside)
  on('focusin', (e) => {
    if (!isInsideOpenRow(e.target)) closeFromOutside()
  })
  on('keydown', (e) => {
    if (e.key === 'Tab' || e.key === 'Escape' || !isInsideOpenRow(e.target)) closeFromOutside()
  })
}

function snapOpen(side: 'end' | 'start') {
  stopGesture()
  open.value = side === 'end'
  startOpen.value = side === 'start'
  if (side === 'end') endFullArmed.value = false
  else startFullArmed.value = false
  offset.value = side === 'end' ? endRailWidth.value : -startRailWidth.value
  haptics.tick()
  startOutsideListen()
}

function fireEnd() {
  if (gestureLocked || props.disabled) return
  gestureLocked = true
  endFullArmed.value = true
  offset.value = Math.max(railWidth(1) + 28, Math.round(rowWidth() * 0.5))
  haptics.warning()
  afterCommitMotion(() => {
    emit('end')
    endFullArmed.value = false
    offset.value = PEEK_WIDTH
  })
}

function fireStart() {
  if (gestureLocked || props.disabled) return
  gestureLocked = true
  startFullArmed.value = true
  offset.value = -Math.max(railWidth(1) + 24, Math.round(rowWidth() * 0.46))
  haptics.impact('medium')
  afterCommitMotion(() => {
    emit('start')
    startFullArmed.value = false
    offset.value = -PEEK_WIDTH
  })
}

watch(
  () => props.held,
  (held, wasHeld) => {
    if (wasHeld && !held) releasePeek()
  },
)

/** Без rubber-cap: свободный улёт; сильный увод → commit ещё в жесте. */
function applyOffset(next: number) {
  if (gestureLocked) return
  let v = next
  if (!endSideEnabled.value) v = Math.min(0, v)
  if (!props.startEnabled) v = Math.max(0, v)
  offset.value = v
  if (v > 0) startOpen.value = false
  if (v < 0) open.value = false

  const thr = snapThreshold.value
  const side = v >= thr ? 'end' : v <= -thr ? 'start' : null
  if (side) {
    if (armed !== side) {
      armed = side
      haptics.tick()
    }
  } else if (armed && Math.abs(v) < thr * 0.75) {
    armed = null
  }

  const width = rowWidth()
  const force = Math.round(width * FORCE_COMMIT_RATIO)
  if (v > 0) {
    const longEnd = longSwipePx(endRailWidth.value, width)
    endFullArmed.value = v >= longEnd
    if (!revealMode.value && v >= Math.max(longEnd, force)) fireEnd()
    return
  }
  if (!settling) endFullArmed.value = false
  if (v < 0) {
    const longStart = longSwipePx(startRailWidth.value, width)
    if (v <= -Math.max(longStart, force)) fireStart()
    else startFullArmed.value = v <= -longStart
  }
}

function commitIfArmed() {
  // Уже сработали mid-drag — touchend только отпускает трекинг
  if (gestureLocked) return
  stopGesture()

  const v = offset.value
  if (v > 0 && endSideEnabled.value) {
    if (!revealMode.value && v >= longSwipePx(endRailWidth.value)) return fireEnd()
    const closing = open.value && (gestureOriginOffset - v > CLOSE_DRAG_PX || velocityX > FLICK_VELOCITY)
    const flicked = velocityX < -FLICK_VELOCITY && v > 18
    if (!closing && (v >= OPEN_PX || flicked || (open.value && v > endRailWidth.value * 0.35))) {
      return snapOpen('end')
    }
  } else if (v < 0 && props.startEnabled) {
    if (v <= -longSwipePx(startRailWidth.value)) return fireStart()
    const closing = startOpen.value && (v - gestureOriginOffset > CLOSE_DRAG_PX || velocityX < -FLICK_VELOCITY)
    const flicked = velocityX > FLICK_VELOCITY && v < -18
    if (!closing && (v <= -OPEN_PX || flicked || (startOpen.value && v < -startRailWidth.value * 0.35))) {
      return snapOpen('start')
    }
  }
  closePanels()
}

function canPull(pull: number) {
  if (pull > 0) return endSideEnabled.value || open.value
  if (pull < 0) return props.startEnabled || startOpen.value
  return true
}

function beginTrack(clientX: number, clientY: number) {
  // Пока модалка держит peek — жест не начинаем
  if (props.held || gestureLocked) return
  tracking = true
  axisLocked = false
  armed = null
  moved = false
  // Учитываем текущий сдвиг (открытая панель), чтобы жест продолжался от неё
  startX = clientX + offset.value
  startY = clientY
  gestureOriginOffset = offset.value
  lastMoveX = clientX
  lastMoveAt = performance.now()
  velocityX = 0
}

function moveTrack(clientX: number, clientY: number): boolean {
  if (!tracking || props.disabled || wheelTracking || gestureLocked) return false
  const dx = clientX - startX
  const dy = clientY - startY

  if (!axisLocked) {
    if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return false
    if (Math.abs(dx) <= Math.abs(dy) * 0.85 || !canPull(-dx)) {
      tracking = false
      return false
    }
    axisLocked = true
    dragging.value = true
  }

  const now = performance.now()
  const dt = now - lastMoveAt
  if (dt > 0 && dt < 90) velocityX = (clientX - lastMoveX) / dt
  lastMoveX = clientX
  lastMoveAt = now
  moved = true
  applyOffset(-dx)
  return true
}

function endTrack() {
  if ((!tracking && !dragging.value) || wheelTracking) return
  tracking = false
  axisLocked = false
  commitIfArmed()
}

function cancelTrack() {
  if (!open.value && !startOpen.value) return reset()
  stopGesture()
  offset.value = open.value ? endRailWidth.value : -startRailWidth.value
}

function onPointerDown(e: PointerEvent) {
  // Touch ведём через touch* (passive: false) — иначе iOS скроллит и шлёт pointercancel
  if (props.disabled || e.button !== 0 || wheelTracking || e.pointerType === 'touch') return
  if (e.clientX < EDGE_GUARD && !open.value) return
  const origin = e.target
  if (origin instanceof HTMLElement && origin.closest('textarea, input, [contenteditable="true"]')) return
  activePointerId = e.pointerId
  beginTrack(e.clientX, e.clientY)
}

function isForeignPointer(e: PointerEvent) {
  return e.pointerType === 'touch' || (activePointerId != null && e.pointerId !== activePointerId)
}

function onPointerMove(e: PointerEvent) {
  if (isForeignPointer(e) || !moveTrack(e.clientX, e.clientY)) return
  e.preventDefault()
  if (dragging.value) {
    try {
      contentEl.value?.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
}

function onPointerUp(e: PointerEvent) {
  if (isForeignPointer(e)) return
  try {
    contentEl.value?.releasePointerCapture(e.pointerId)
  } catch {
    /* ignore */
  }
  endTrack()
}

function onPointerCancel(e: PointerEvent) {
  if (e.pointerType !== 'touch') reset()
}

function onTouchStart(e: TouchEvent) {
  if (props.disabled || wheelTracking || e.touches.length !== 1) return
  const touch = e.touches[0]!
  if (touch.clientX < EDGE_GUARD && !open.value) return
  beginTrack(touch.clientX, touch.clientY)
}

function onTouchMove(e: TouchEvent) {
  if (!tracking || props.disabled || wheelTracking) return
  if (e.touches.length !== 1) return reset()
  const touch = e.touches[0]!
  if (moveTrack(touch.clientX, touch.clientY)) e.preventDefault()
}

function onTouchCancel() {
  // Браузер перехватил жест — просто откат, без ложного commit
  if (dragging.value || tracking) cancelTrack()
}

function onClickCapture(e: MouseEvent) {
  if (!moved && !open.value && !startOpen.value) return
  e.preventDefault()
  e.stopPropagation()
  if (moved) moved = false
  else reset()
}

function onSideClick(side: 'end' | 'start') {
  const isOpen = side === 'end' ? open : startOpen
  if (props.disabled || gestureLocked || !isOpen.value) return
  gestureLocked = true
  if (side === 'end') {
    haptics.warning()
    emit('end')
    endFullArmed.value = false
  } else {
    haptics.impact('medium')
    emit('start')
    startFullArmed.value = false
  }
  isOpen.value = false
  offset.value = side === 'end' ? PEEK_WIDTH : -PEEK_WIDTH
  stopOutsideListen()
  void nextTick(() => {
    if (!props.held) releasePeek()
  })
}

function onActionClick(id: string) {
  if (props.disabled || gestureLocked) return
  gestureLocked = true
  haptics.impact('medium')
  emit('action', id)
  dragging.value = false
  settling = true
  open.value = false
  startOpen.value = false
  offset.value = 0
  stopOutsideListen()
  clearMotionTimers()
  finishSettling(340)
}

function onWheel(e: WheelEvent) {
  if (props.disabled || e.ctrlKey || tracking) return

  const scale = wheelScale(e, 400)
  const rawX = e.deltaX * scale
  const rawY = e.deltaY * scale
  const pull = e.shiftKey ? -(Math.abs(rawX) >= Math.abs(rawY) ? rawX : rawY) : rawX
  const absX = Math.abs(pull)
  const absY = e.shiftKey ? 0 : Math.abs(rawY)

  if (!wheelTracking) {
    if (absX < WHEEL_START || absY > absX * 1.25 || !canPull(pull)) return
    wheelTracking = true
    dragging.value = true
    armed = null
  } else if (absY > absX * 1.6 && Math.abs(offset.value) < snapThreshold.value * 0.35) {
    return cancelTrack()
  }

  e.preventDefault()
  e.stopPropagation()

  applyOffset(offset.value + pull)

  clearTimeout(wheelIdleTimer)
  wheelIdleTimer = setTimeout(() => {
    if (wheelTracking) commitIfArmed()
  }, WHEEL_IDLE_MS)
}

watch(
  () => props.disabled,
  (next) => {
    // Не сбрасывать peek, пока модалка держит held
    if (next && !props.held && !gestureLocked) reset()
  },
)

watch([open, startOpen], ([isOpen, isStartOpen]) => {
  if (isOpen || isStartOpen) startOutsideListen()
  else stopOutsideListen()
})

useEventListener(contentEl, 'touchstart', onTouchStart, { passive: true })
useEventListener(contentEl, 'touchmove', onTouchMove, { passive: false })
useEventListener(contentEl, 'touchend', endTrack)
useEventListener(contentEl, 'touchcancel', onTouchCancel)

onBeforeUnmount(() => {
  stopOutsideListen()
  clearOutsideClickSuppress()
  clearMotionTimers()
  clearTimeout(wheelIdleTimer)
})
</script>

<template>
  <div
    ref="rootEl"
    class="swipe-delete"
    :class="{
      'swipe-delete--disabled': disabled,
      'swipe-delete--dragging': dragging,
      'swipe-delete--open': open,
      'swipe-delete--start-open': startOpen,
      'swipe-delete--dir-end': offset > 0,
      'swipe-delete--dir-start': offset < 0,
      'swipe-delete--start-full': startFullArmed,
      'swipe-delete--end-full': endFullArmed,
    }"
    :style="{ '--swipe-progress': swipeProgress }"
    @wheel.capture="onWheel"
  >
    <div
      v-if="endSideEnabled"
      class="swipe-delete__panel swipe-delete__panel--end"
      :class="{ 'swipe-delete__panel--full': !revealMode && endFullArmed }"
      :style="{ width: `${Math.max(endRailWidth, offset)}px` }"
    >
      <template v-if="revealMode">
        <button
          v-for="action in endActions"
          :key="action.id"
          type="button"
          class="swipe-delete__btn"
          data-haptic="off"
          :class="`swipe-delete__btn--${action.tone}`"
          :aria-label="action.label"
          @click.stop="onActionClick(action.id)"
        >
          <AppIcon :name="action.icon" size="1.15rem" />
          <span>{{ action.label }}</span>
        </button>
      </template>
      <button
        v-else
        type="button"
        class="swipe-delete__btn swipe-delete__btn--danger"
        data-haptic="off"
        :aria-label="t('common.delete')"
        @click.stop="onSideClick('end')"
      >
        <AppIcon :name="icons.trash" size="1.15rem" />
        <span>{{ t('common.delete') }}</span>
      </button>
    </div>
    <div
      v-if="startEnabled"
      class="swipe-delete__panel swipe-delete__panel--start"
      :class="{ 'swipe-delete__panel--full': startFullArmed }"
      :style="{ width: `${Math.max(startRailWidth, -offset)}px` }"
    >
      <button
        type="button"
        class="swipe-delete__btn swipe-delete__btn--accent"
        data-haptic="off"
        :aria-label="t('songs.addToSetShort')"
        @click.stop="onSideClick('start')"
      >
        <AppIcon :name="icons.playlist" size="1.15rem" />
        <span>{{ t('songs.addToSetShort') }}</span>
      </button>
    </div>
    <div
      ref="contentEl"
      class="swipe-delete__content"
      :style="contentStyle"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerCancel"
      @click.capture="onClickCapture"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.swipe-delete {
  --swipe-chip-radius: max(var(--app-radius-sm), calc(var(--app-radius) - 6px));
  position: relative;
  overflow: hidden;
  /* Не inherit — у родителя часто radius 0, и подложка торчит квадратом.
     В сплошном .app-list сбрасываем в main.css. */
  border-radius: var(--app-radius);
  touch-action: pan-y;
  background: color-mix(in srgb, var(--app-bg) 72%, var(--app-surface));
  isolation: isolate;
}

.swipe-delete--disabled {
  touch-action: auto;
}

.swipe-delete__panel {
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 0;
  display: flex;
  align-items: stretch;
  gap: 6px;
  box-sizing: border-box;
  padding: 6px;
  container-type: size;
  pointer-events: none;
  visibility: hidden;
  transition:
    width 340ms cubic-bezier(0.22, 1, 0.36, 1),
    gap 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.swipe-delete--dir-start .swipe-delete__panel--start,
.swipe-delete--start-open:not(.swipe-delete--dir-end) .swipe-delete__panel--start,
.swipe-delete--start-full:not(.swipe-delete--dir-end) .swipe-delete__panel--start,
.swipe-delete--dir-end .swipe-delete__panel--end,
.swipe-delete--open:not(.swipe-delete--dir-start) .swipe-delete__panel--end,
.swipe-delete--end-full:not(.swipe-delete--dir-start) .swipe-delete__panel--end {
  visibility: visible;
}

.swipe-delete--dragging .swipe-delete__panel {
  transition: gap 280ms cubic-bezier(0.22, 1, 0.36, 1);
}

.swipe-delete__panel--end {
  right: 0;
  justify-content: flex-end;
}

.swipe-delete__panel--start {
  left: 0;
  justify-content: flex-start;
}

.swipe-delete--open .swipe-delete__panel--end,
.swipe-delete--start-open .swipe-delete__panel--start {
  pointer-events: auto;
}

.swipe-delete--open .swipe-delete__panel--end,
.swipe-delete--end-full .swipe-delete__panel--end {
  visibility: visible;
}

.swipe-delete__btn {
  flex: 0 0 96px;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  box-sizing: border-box;
  width: 96px;
  min-width: 0;
  margin: 0;
  padding: 0.35rem 0.3rem;
  overflow: hidden;
  border: 0;
  border-radius: var(--swipe-chip-radius);
  color: #fff;
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.15;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transform: scale(calc(0.62 + 0.38 * var(--swipe-progress, 1)));
  opacity: calc(0.2 + 0.8 * var(--swipe-progress, 1));
  transform-origin: center center;
  transition:
    transform 280ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 240ms ease,
    flex-basis 320ms cubic-bezier(0.22, 1, 0.36, 1),
    width 320ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 220ms ease;
}

.swipe-delete--dragging .swipe-delete__btn {
  transition:
    background-color 180ms ease,
    flex-basis 280ms cubic-bezier(0.22, 1, 0.36, 1),
    width 280ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 180ms ease,
    transform 180ms ease;
}

.swipe-delete__btn span {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}

@container (max-height: 56px) {
  .swipe-delete__btn {
    flex-direction: row;
    gap: 0.28rem;
    padding-inline: 0.35rem;
    font-size: 0.68rem;
  }

  .swipe-delete__btn :deep(svg),
  .swipe-delete__btn :deep(.app-icon) {
    width: 0.95rem;
    height: 0.95rem;
  }
}

.swipe-delete__btn--danger {
  background: var(--app-destructive);
}

.swipe-delete__btn--accent {
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

.swipe-delete__panel--full {
  gap: 0;
}

.swipe-delete__panel--full .swipe-delete__btn {
  flex: 1 1 auto;
  width: auto;
  transform: scale(1);
  opacity: 1;
}

.swipe-delete__panel--start.swipe-delete__panel--full .swipe-delete__btn {
  background: var(--app-success);
  color: #fff;
}

.swipe-delete__content {
  position: relative;
  z-index: 1;
  border-radius: inherit;
  background: var(--app-surface);
  /* Нужен для non-passive touchmove + блокировки вертикального скролла после lock */
  touch-action: pan-y;
}

.swipe-delete--dragging,
.swipe-delete--dragging .swipe-delete__content {
  touch-action: none;
}

@media (prefers-reduced-motion: reduce) {
  .swipe-delete__panel,
  .swipe-delete__btn,
  .swipe-delete__content {
    transition-duration: 1ms;
  }
}
</style>
