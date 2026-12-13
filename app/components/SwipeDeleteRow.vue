<script lang="ts">
/** Одновременно открыта только одна swipe-панель. */
</script>

<script setup lang="ts">
import { icons, type AppIconName } from '~/utils/icons'
const openSwipeClosers = new Set<() => void>()

export type SwipeActionTone = 'danger' | 'accent' | 'neutral'

export type SwipeAction = {
  id: string
  label: string
  icon?: AppIconName
  tone?: SwipeActionTone
  /** Полный свайп применяет это действие, как в Telegram. */
  primary?: boolean
}

/**
 * Горизонтальный свайп:
 * - влево (end) → удаление (commit) или панель кнопок (endActions, как в Telegram)
 * - вправо (start) → доп. действие
 * ПК: wheel / Shift+колёсико над строкой.
 * Мобилка: non-passive touchmove, иначе браузер скроллит и рвёт жест.
 */
const props = withDefaults(
  defineProps<{
    disabled?: boolean
    threshold?: number
    /** Свайп влево → commit (по умолчанию удаление). Игнор., если заданы endActions. */
    endEnabled?: boolean
    /** Свайп вправо → start */
    startEnabled?: boolean
    endLabel?: string
    startLabel?: string
    endIcon?: AppIconName
    startIcon?: AppIconName
    /**
     * Несколько кнопок справа (Telegram-style): свайп открывает панель,
     * действие срабатывает по тапу. Отключает auto-commit влево.
     */
    endActions?: SwipeAction[]
    /**
     * Несколько кнопок слева: свайп вправо открывает панель,
     * действие срабатывает по тапу. Отключает auto-commit вправо.
     */
    startActions?: SwipeAction[]
    /** После свайпа вправо оставить peek. false — сразу вернуть строку. */
    startPeek?: boolean
    /**
     * Держать peek (кнопка под карточкой), пока открыта модалка.
     * false → плавно вернуть карточку.
     */
    held?: boolean
  }>(),
  {
    disabled: false,
    threshold: 64,
    endEnabled: true,
    startEnabled: false,
    endLabel: undefined,
    startLabel: undefined,
    endIcon: undefined,
    startIcon: undefined,
    endActions: undefined,
    startActions: undefined,
    startPeek: true,
    held: false,
  },
)

const emit = defineEmits<{
  /** @deprecated используй end — оставлен для совместимости */
  commit: []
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
/** Без transition: commit не ждёт пружину карточки */
const snapInstant = ref(false)
/** Пока жест горизонтальный/ещё определяется — PTR и edge-swipe на паузе */
const trackingUi = ref(false)
const contentEl = ref<HTMLElement | null>(null)
const rootEl = ref<HTMLElement | null>(null)
let suppressOutsideClick = false
let outsideListening = false
let outsideTouchX = 0
let outsideTouchY = 0

let startX = 0
let startY = 0
let gestureOriginOffset = 0
let lastMoveX = 0
let lastMoveAt = 0
let velocityX = 0
let tracking = false
let axis: 'h' | 'v' | null = null
let armed: 'end' | 'start' | null = null
let moved = false
/** Уже сработали end/start в этом жесте (в т.ч. mid-drag force-commit) */
let gestureLocked = false
let activePointerId: number | null = null
let wheelTracking = false
let wheelIdleTimer: ReturnType<typeof setTimeout> | null = null
let snapInstantTimer: ReturnType<typeof setTimeout> | null = null
const EDGE_GUARD = 22
const AXIS_LOCK = 8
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
/**
 * Force-commit mid-drag только на почти полном уводе.
 * На отпускании хватает обычного threshold (~64px).
 */
const FORCE_COMMIT_RATIO = 0.9

const revealMode = computed(() => (props.endActions?.length ?? 0) > 0)
const revealActions = computed(() => props.endActions ?? [])
function railWidth(count: number) {
  if (!count) return 0
  return ACTION_PAD * 2 + count * ACTION_BTN_WIDTH + (count - 1) * ACTION_GAP
}

const revealWidth = computed(() => railWidth(revealActions.value.length))
const startRevealMode = computed(() => (props.startActions?.length ?? 0) > 0)
const startRevealActions = computed(() => props.startActions ?? [])
const startRevealWidth = computed(() => railWidth(startRevealActions.value.length))
const endRailWidth = computed(() =>
  revealMode.value ? revealWidth.value : railWidth(endSideEnabled.value ? 1 : 0),
)
const startRailWidth = computed(() =>
  startRevealMode.value ? startRevealWidth.value : railWidth(startSideEnabled.value ? 1 : 0),
)
const startPrimaryAction = computed(() =>
  startRevealActions.value.find(action => action.primary) ?? null,
)
const startFullArmed = ref(false)
const endFullArmed = ref(false)
const settling = ref(false)
let alive = true
let settleTimer: ReturnType<typeof setTimeout> | null = null
let closeTimer: ReturnType<typeof setTimeout> | null = null
const endSideEnabled = computed(() =>
  revealMode.value ? true : props.endEnabled,
)
const startSideEnabled = computed(() =>
  startRevealMode.value ? true : props.startEnabled,
)
const snapThreshold = computed(() => {
  if (revealMode.value && offset.value >= 0) {
    return Math.min(props.threshold, revealWidth.value * 0.45)
  }
  if (startRevealMode.value && offset.value <= 0) {
    return Math.min(props.threshold, startRevealWidth.value * 0.45)
  }
  return props.threshold
})

const endLabelText = computed(() => props.endLabel ?? t('common.delete'))
const startLabelText = computed(() => props.startLabel ?? t('songs.addToSetShort'))
const endIconName = computed(() => props.endIcon ?? icons.trash)
const startIconName = computed(() => props.startIcon ?? icons.playlist)

const contentStyle = computed(() => ({
  transform: offset.value ? `translate3d(${-offset.value}px, 0, 0)` : undefined,
  transition:
    dragging.value || snapInstant.value
      ? 'none'
      : 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
}))

const swipeProgress = computed(() => {
  const span = offset.value < 0 ? startRailWidth.value : endRailWidth.value
  if (!span) return 0
  return Math.min(1, Math.abs(offset.value) / span)
})

const rootStyle = computed(() => ({
  '--swipe-progress': String(swipeProgress.value),
  '--swipe-reveal': `${Math.abs(offset.value)}px`,
  '--swipe-chip-width': `${ACTION_BTN_WIDTH}px`,
}))

const showEndAction = computed(
  () =>
    !revealMode.value
    && (offset.value > 0.5 || (dragging.value && offset.value >= 0)),
)
const showStartAction = computed(
  () =>
    !startRevealMode.value
    && (offset.value < -0.5 || (dragging.value && offset.value <= 0)),
)
const showStartRevealPanel = computed(
  () =>
    startRevealMode.value
    && (offset.value < -0.5 || startOpen.value || (dragging.value && offset.value <= 0)),
)
const showRevealPanel = computed(
  () =>
    revealMode.value
    && (offset.value > 0.5 || open.value || (dragging.value && offset.value >= 0)),
)

function clearWheelIdle() {
  if (wheelIdleTimer !== null) {
    clearTimeout(wheelIdleTimer)
    wheelIdleTimer = null
  }
}

function clearSnapInstantTimer() {
  if (snapInstantTimer !== null) {
    clearTimeout(snapInstantTimer)
    snapInstantTimer = null
  }
}

function forceCommitPx() {
  const width = contentEl.value?.offsetWidth ?? 320
  return Math.round(width * FORCE_COMMIT_RATIO)
}

/** Полный увод вправо применяет основное действие панели. */
function startFullPx() {
  const width = contentEl.value?.offsetWidth ?? 320
  return Math.max(startRevealWidth.value + 36, Math.round(width * 0.52))
}

function startForcePx() {
  const width = contentEl.value?.offsetWidth ?? 320
  return Math.round(width * 0.72)
}

function clearMotionTimers() {
  if (settleTimer !== null) {
    clearTimeout(settleTimer)
    settleTimer = null
  }
  if (closeTimer !== null) {
    clearTimeout(closeTimer)
    closeTimer = null
  }
}

function afterCommitMotion(run: () => void) {
  settling.value = true
  dragging.value = false
  settleTimer = setTimeout(() => {
    settleTimer = null
    if (!alive) return
    run()
    closeTimer = setTimeout(() => {
      closeTimer = null
      if (!alive) return
      settling.value = false
      startFullArmed.value = false
      endFullArmed.value = false
      gestureLocked = false
    }, 360)
  }, 200)
}

function fireStartPrimary() {
  const action = startPrimaryAction.value
  if (!action || gestureLocked || props.disabled) return
  gestureLocked = true
  startFullArmed.value = true
  const width = contentEl.value?.offsetWidth ?? 320
  offset.value = -Math.round(width * 0.86)
  haptics.impact('medium')
  afterCommitMotion(() => {
    emit('action', action.id)
    offset.value = 0
    startOpen.value = false
  })
}

function stopGesture() {
  tracking = false
  trackingUi.value = false
  axis = null
  armed = null
  activePointerId = null
  wheelTracking = false
  clearWheelIdle()
  dragging.value = false
}

/** Плавный возврат после закрытия модалки */
function releasePeek() {
  clearSnapInstantTimer()
  stopGesture()
  gestureLocked = false
  snapInstant.value = false
  open.value = false
  startOpen.value = false
  startFullArmed.value = false
  endFullArmed.value = false
  offset.value = 0
  stopOutsideListen()
}

function reset() {
  clearSnapInstantTimer()
  clearMotionTimers()
  stopGesture()
  moved = false
  gestureLocked = false
  snapInstant.value = false
  settling.value = false
  open.value = false
  startOpen.value = false
  offset.value = 0
  stopOutsideListen()
  closeTimer = setTimeout(() => {
    closeTimer = null
    startFullArmed.value = false
    endFullArmed.value = false
  }, 340)
}

function closeFromOutside() {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  reset()
}

function closeOtherSwipes() {
  for (const close of [...openSwipeClosers]) {
    if (close !== closeFromOutside) close()
  }
}

function isInsideOpenRow(target: EventTarget | null) {
  const root = rootEl.value
  return Boolean(root && target instanceof Node && root.contains(target))
}

function armOutsideClickSuppress() {
  suppressOutsideClick = true
  document.addEventListener('click', onDocClickCapture, true)
  queueMicrotask(() => {
    if (!suppressOutsideClick) return
    document.addEventListener('pointerdown', onSuppressPointerDown, true)
  })
}

function stopOutsideListen() {
  if (!outsideListening || !import.meta.client) return
  outsideListening = false
  document.removeEventListener('pointerdown', onDocPointerDown, true)
  document.removeEventListener('touchstart', onDocTouchStart, true)
  document.removeEventListener('touchmove', onDocTouchMove, true)
  document.removeEventListener('wheel', onDocWheel, true)
  document.removeEventListener('scroll', onDocScroll, true)
  document.removeEventListener('focusin', onDocFocusIn, true)
  document.removeEventListener('keydown', onDocKeyDown, true)
  openSwipeClosers.delete(closeFromOutside)
}

function startOutsideListen() {
  if (!import.meta.client) return
  closeOtherSwipes()
  openSwipeClosers.add(closeFromOutside)
  if (outsideListening) return
  outsideListening = true
  document.addEventListener('pointerdown', onDocPointerDown, true)
  document.addEventListener('touchstart', onDocTouchStart, true)
  document.addEventListener('touchmove', onDocTouchMove, true)
  document.addEventListener('wheel', onDocWheel, { capture: true, passive: true })
  document.addEventListener('scroll', onDocScroll, true)
  document.addEventListener('focusin', onDocFocusIn, true)
  document.addEventListener('keydown', onDocKeyDown, true)
}

function clearOutsideClickSuppress() {
  suppressOutsideClick = false
  if (!import.meta.client) return
  document.removeEventListener('click', onDocClickCapture, true)
  document.removeEventListener('pointerdown', onSuppressPointerDown, true)
}

function onSuppressPointerDown() {
  clearOutsideClickSuppress()
}

function onDocClickCapture(e: MouseEvent) {
  if (!suppressOutsideClick) return
  clearOutsideClickSuppress()
  e.preventDefault()
  e.stopPropagation()
}

function onDocPointerDown(e: PointerEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  if (isInsideOpenRow(e.target)) return
  closeFromOutside()
  armOutsideClickSuppress()
}

function onDocTouchStart(e: TouchEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  const touch = e.touches[0]
  if (touch) {
    outsideTouchX = touch.clientX
    outsideTouchY = touch.clientY
  }
  if (isInsideOpenRow(e.target)) return
  closeFromOutside()
  armOutsideClickSuppress()
}

function onDocTouchMove(e: TouchEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  if (!isInsideOpenRow(e.target)) {
    closeFromOutside()
    return
  }
  const touch = e.touches[0]
  if (!touch) return
  const dx = touch.clientX - outsideTouchX
  const dy = touch.clientY - outsideTouchY
  if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
    closeFromOutside()
  }
}

function onDocWheel(e: WheelEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  if (isInsideOpenRow(e.target)) {
    const absX = Math.abs(e.deltaX)
    const absY = Math.abs(e.deltaY)
    const horizontal = e.shiftKey || absX >= absY
    if (horizontal) return
  }
  closeFromOutside()
}

function onDocScroll() {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  closeFromOutside()
}

function onDocFocusIn(e: FocusEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  if (isInsideOpenRow(e.target)) return
  closeFromOutside()
}

function onDocKeyDown(e: KeyboardEvent) {
  if (props.held) return
  if (!open.value && !startOpen.value) return
  if (e.key === 'Tab' || e.key === 'Escape' || !isInsideOpenRow(e.target)) {
    closeFromOutside()
  }
}

function snapOpen() {
  stopGesture()
  open.value = true
  startOpen.value = false
  endFullArmed.value = false
  offset.value = revealMode.value ? revealWidth.value : endRailWidth.value
  haptics.tick()
  startOutsideListen()
}

function snapOpenStart() {
  stopGesture()
  startOpen.value = true
  open.value = false
  startFullArmed.value = false
  offset.value = -(startRevealMode.value ? startRevealWidth.value : startRailWidth.value)
  haptics.tick()
  startOutsideListen()
}

function closePanels() {
  open.value = false
  startOpen.value = false
  startFullArmed.value = false
  endFullArmed.value = false
  offset.value = 0
  stopOutsideListen()
}

function settleAfterAction() {
  void nextTick(() => {
    if (!alive || props.held) return
    releasePeek()
  })
}

function clampSigned(next: number) {
  let v = next
  if (!endSideEnabled.value) v = Math.min(0, v)
  if (!startSideEnabled.value) v = Math.max(0, v)
  return v
}

function fireEnd() {
  if (gestureLocked || props.disabled) return
  gestureLocked = true
  endFullArmed.value = true
  dragging.value = false
  const width = contentEl.value?.offsetWidth ?? 320
  offset.value = Math.max(railWidth(1) + 28, Math.round(width * 0.5))
  haptics.warning()
  afterCommitMotion(() => {
    emit('end')
    emit('commit')
    endFullArmed.value = false
    offset.value = PEEK_WIDTH
  })
}

function fireStart() {
  if (gestureLocked || props.disabled) return
  gestureLocked = true
  startFullArmed.value = true
  dragging.value = false
  const width = contentEl.value?.offsetWidth ?? 320
  offset.value = -Math.max(railWidth(1) + 24, Math.round(width * 0.46))
  haptics.impact('medium')
  afterCommitMotion(() => {
    emit('start')
    startFullArmed.value = false
    offset.value = props.startPeek ? -PEEK_WIDTH : 0
  })
}

watch(
  () => props.held,
  (held, wasHeld) => {
    if (wasHeld && !held) {
      releasePeek()
    }
  },
)

/** Без rubber-cap: свободный улёт; сильный увод → commit ещё в жесте. */
function applyOffset(next: number) {
  if (gestureLocked) return
  offset.value = clampSigned(next)
  if (offset.value > 0) startOpen.value = false
  if (offset.value < 0) open.value = false
  const abs = Math.abs(offset.value)
  const thr = snapThreshold.value
  if (offset.value >= thr) {
    if (armed !== 'end') {
      armed = 'end'
      haptics.tick()
    }
  } else if (offset.value <= -thr) {
    if (armed !== 'start') {
      armed = 'start'
      haptics.tick()
    }
  } else if (armed && abs < thr * 0.75) {
    armed = null
  }

  if (offset.value > 0) {
    const width = contentEl.value?.offsetWidth ?? 320
    endFullArmed.value = offset.value >= Math.max(endRailWidth.value + 40, Math.round(width * 0.55))
  } else if (!settling.value) {
    endFullArmed.value = false
  }

  if (revealMode.value && offset.value > 0) return
  if (startRevealMode.value && offset.value < 0) {
    const full = startPrimaryAction.value && offset.value <= -startFullPx()
    if (full && !startFullArmed.value) {
      startFullArmed.value = true
      haptics.tick()
    } else if (!full && startFullArmed.value) {
      startFullArmed.value = false
    }
    if (
      startPrimaryAction.value
      && offset.value <= -startForcePx()
    ) {
      fireStartPrimary()
    }
    return
  }

  const width = contentEl.value?.offsetWidth ?? 320
  const longEnd = Math.max(endRailWidth.value + 40, Math.round(width * 0.55))
  const longStart = Math.max(startRailWidth.value + 40, Math.round(width * 0.55))
  if (endSideEnabled.value && !revealMode.value && offset.value >= Math.max(longEnd, forceCommitPx())) {
    fireEnd()
    return
  }
  if (
    startSideEnabled.value
    && !startRevealMode.value
    && offset.value <= -Math.max(longStart, forceCommitPx())
  ) {
    fireStart()
    return
  }

  if (startSideEnabled.value && !startRevealMode.value && offset.value < 0) {
    startFullArmed.value = offset.value <= -longStart
  }
}

function commitIfArmed() {
  // Уже сработали mid-drag — touchend только отпускает трекинг
  if (gestureLocked) {
    return
  }

  wheelTracking = false
  tracking = false
  trackingUi.value = false
  axis = null
  activePointerId = null
  armed = null
  dragging.value = false

  const width = contentEl.value?.offsetWidth ?? 320
  const longEnd = Math.max(endRailWidth.value + 40, Math.round(width * 0.55))
  const longStart = Math.max(startRailWidth.value + 40, Math.round(width * 0.55))
  const flickedEnd = velocityX < -FLICK_VELOCITY && offset.value > 18
  const flickedStart = velocityX > FLICK_VELOCITY && offset.value < -18

  if (offset.value > 0 && endSideEnabled.value) {
    if (!revealMode.value && offset.value >= longEnd) {
      fireEnd()
      return
    }
    const closing = open.value && (
      gestureOriginOffset - offset.value > CLOSE_DRAG_PX
      || velocityX > FLICK_VELOCITY
    )
    const shouldOpen = !closing && (
      offset.value >= OPEN_PX
      || flickedEnd
      || (open.value && offset.value > endRailWidth.value * 0.35)
    )
    if (shouldOpen) {
      snapOpen()
      return
    }
    closePanels()
    return
  }

  if (offset.value < 0 && startSideEnabled.value) {
    if (startRevealMode.value && startPrimaryAction.value && offset.value <= -startFullPx()) {
      fireStartPrimary()
      return
    }
    if (!startRevealMode.value && offset.value <= -longStart) {
      fireStart()
      return
    }
    const closing = startOpen.value && (
      offset.value - gestureOriginOffset > CLOSE_DRAG_PX
      || velocityX < -FLICK_VELOCITY
    )
    const openWidth = startRevealMode.value ? startRevealWidth.value : startRailWidth.value
    const shouldOpen = !closing && (
      offset.value <= -OPEN_PX
      || flickedStart
      || (startOpen.value && offset.value < -openWidth * 0.35)
    )
    if (shouldOpen) {
      snapOpenStart()
      return
    }
    closePanels()
    return
  }

  if (startOpen.value && offset.value >= 0) {
    closePanels()
    return
  }
  if (open.value && offset.value <= 0) {
    closePanels()
    return
  }
  closePanels()
}

function beginTrack(clientX: number, clientY: number) {
  // Пока модалка держит peek — жест не начинаем
  if (props.held || gestureLocked) return
  tracking = true
  trackingUi.value = true
  axis = null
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

  if (!axis) {
    if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return false
    axis = Math.abs(dx) > Math.abs(dy) * 0.85 ? 'h' : 'v'
    if (axis === 'v') {
      tracking = false
      trackingUi.value = false
      return false
    }
    if (dx < 0 && !endSideEnabled.value && !open.value) {
      tracking = false
      trackingUi.value = false
      return false
    }
    if (dx > 0 && !startSideEnabled.value && !startOpen.value) {
      tracking = false
      trackingUi.value = false
      return false
    }
    dragging.value = true
  }

  if (axis !== 'h') return false
  const now = performance.now()
  const dt = now - lastMoveAt
  if (lastMoveAt && dt > 0 && dt < 90) {
    velocityX = (clientX - lastMoveX) / dt
  }
  lastMoveX = clientX
  lastMoveAt = now
  moved = true
  applyOffset(-dx)
  return true
}

function endTrack() {
  if (!tracking && !dragging.value) return
  if (wheelTracking) return
  tracking = false
  trackingUi.value = false
  axis = null
  commitIfArmed()
}

function onPointerDown(e: PointerEvent) {
  if (props.disabled || e.button !== 0) return
  if (e.clientX < EDGE_GUARD && !open.value) return
  if (wheelTracking) return
  // Touch ведём через touch* (passive: false) — иначе iOS скроллит и шлёт pointercancel
  if (e.pointerType === 'touch') return
  const origin = e.target
  if (
    origin instanceof HTMLElement
    && origin.closest('textarea, input, [contenteditable="true"]')
  ) {
    return
  }
  activePointerId = e.pointerId
  beginTrack(e.clientX, e.clientY)
}

function onPointerMove(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  if (activePointerId != null && e.pointerId !== activePointerId) return
  if (!moveTrack(e.clientX, e.clientY)) return
  e.preventDefault()
  if (dragging.value && contentEl.value) {
    try {
      contentEl.value.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  if (activePointerId != null && e.pointerId !== activePointerId) return
  if (contentEl.value) {
    try {
      contentEl.value.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }
  endTrack()
}

function onPointerCancel(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  reset()
}

function onTouchStart(e: TouchEvent) {
  if (props.disabled || wheelTracking) return
  if (e.touches.length !== 1) return
  const touch = e.touches[0]
  if (!touch) return
  if (touch.clientX < EDGE_GUARD && !open.value) return
  beginTrack(touch.clientX, touch.clientY)
}

function onTouchMove(e: TouchEvent) {
  if (!tracking || props.disabled || wheelTracking) return
  if (e.touches.length !== 1) {
    reset()
    return
  }
  const touch = e.touches[0]
  if (!touch) return
  if (moveTrack(touch.clientX, touch.clientY)) {
    e.preventDefault()
  }
}

function onTouchEnd() {
  endTrack()
}

function onTouchCancel() {
  // Браузер перехватил жест — просто откат, без ложного commit
  if (dragging.value || tracking) {
    if (open.value) {
      tracking = false
      trackingUi.value = false
      axis = null
      dragging.value = false
      offset.value = revealWidth.value
    } else if (startOpen.value) {
      tracking = false
      trackingUi.value = false
      axis = null
      dragging.value = false
      offset.value = -startRevealWidth.value
    } else {
      reset()
    }
  }
}

function onClickCapture(e: MouseEvent) {
  if (moved) {
    e.preventDefault()
    e.stopPropagation()
    moved = false
    return
  }
  if (open.value || startOpen.value) {
    e.preventDefault()
    e.stopPropagation()
    reset()
  }
}

function onEndActionClick() {
  if (props.disabled || gestureLocked || !open.value) return
  gestureLocked = true
  haptics.warning()
  emit('end')
  emit('commit')
  endFullArmed.value = false
  open.value = false
  offset.value = PEEK_WIDTH
  stopOutsideListen()
  settleAfterAction()
}

function onStartActionClick() {
  if (props.disabled || gestureLocked || !startOpen.value) return
  gestureLocked = true
  haptics.impact('medium')
  emit('start')
  startFullArmed.value = false
  startOpen.value = false
  stopOutsideListen()
  if (!props.startPeek) {
    offset.value = 0
    gestureLocked = false
    return
  }
  offset.value = -PEEK_WIDTH
  settleAfterAction()
}

function onActionClick(id: string) {
  if (props.disabled || gestureLocked) return
  gestureLocked = true
  haptics.impact('medium')
  emit('action', id)
  dragging.value = false
  settling.value = true
  open.value = false
  startOpen.value = false
  offset.value = 0
  stopOutsideListen()
  clearMotionTimers()
  closeTimer = setTimeout(() => {
    closeTimer = null
    if (!alive) return
    settling.value = false
    startFullArmed.value = false
    endFullArmed.value = false
    gestureLocked = false
  }, 340)
}

function onWheel(e: WheelEvent) {
  if (props.disabled || e.ctrlKey || tracking) return

  const scale =
    e.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 16
      : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? 400
        : 1
  const rawX = e.deltaX * scale
  const rawY = e.deltaY * scale

  let pull: number
  let absX: number
  let absY: number
  if (e.shiftKey) {
    const horizontal = Math.abs(rawX) >= Math.abs(rawY) ? rawX : rawY
    pull = -horizontal
    absX = Math.abs(horizontal)
    absY = 0
  } else {
    pull = rawX
    absX = Math.abs(rawX)
    absY = Math.abs(rawY)
  }

  if (!wheelTracking) {
    if (absX < WHEEL_START || absY > absX * 1.25) return
    if (pull > 0 && !endSideEnabled.value && !open.value) return
    if (pull < 0 && !startSideEnabled.value && !startOpen.value) return
    if (pull === 0) return
    wheelTracking = true
    dragging.value = true
    armed = null
  } else if (!e.shiftKey && absY > absX * 1.6 && Math.abs(offset.value) < snapThreshold.value * 0.35) {
    if (open.value) {
      wheelTracking = false
      dragging.value = false
      offset.value = revealWidth.value
    } else if (startOpen.value) {
      wheelTracking = false
      dragging.value = false
      offset.value = -startRevealWidth.value
    } else {
      reset()
    }
    return
  }

  e.preventDefault()
  e.stopPropagation()

  applyOffset(offset.value + pull)

  clearWheelIdle()
  wheelIdleTimer = setTimeout(() => {
    wheelIdleTimer = null
    if (!wheelTracking) return
    commitIfArmed()
  }, WHEEL_IDLE_MS)
}

watch(
  () => props.disabled,
  (next) => {
    // Не сбрасывать peek, пока модалка держит held
    if (next && !props.held && !gestureLocked) {
      reset()
    }
  },
)

onMounted(() => {
  const el = contentEl.value
  if (!el) return
  el.addEventListener('touchstart', onTouchStart, { passive: true })
  el.addEventListener('touchmove', onTouchMove, { passive: false })
  el.addEventListener('touchend', onTouchEnd)
  el.addEventListener('touchcancel', onTouchCancel)
})

watch([open, startOpen], ([isOpen, isStartOpen]) => {
  if (isOpen || isStartOpen) startOutsideListen()
  else stopOutsideListen()
})

onBeforeUnmount(() => {
  alive = false
  stopOutsideListen()
  clearOutsideClickSuppress()
  clearMotionTimers()
  clearWheelIdle()
  clearSnapInstantTimer()
  const el = contentEl.value
  if (!el) return
  el.removeEventListener('touchstart', onTouchStart)
  el.removeEventListener('touchmove', onTouchMove)
  el.removeEventListener('touchend', onTouchEnd)
  el.removeEventListener('touchcancel', onTouchCancel)
})

defineExpose({ reset })
</script>

<template>
  <div
    ref="rootEl"
    class="swipe-delete"
    :class="{
      'swipe-delete--disabled': disabled,
      'swipe-delete--tracking': trackingUi,
      'swipe-delete--dragging': dragging,
      'swipe-delete--settling': settling,
      'swipe-delete--open': open,
      'swipe-delete--start-open': startOpen,
      'swipe-delete--reveal': revealMode || startRevealMode,
      'swipe-delete--armed-end': offset >= snapThreshold,
      'swipe-delete--armed-start': offset <= -snapThreshold,
      'swipe-delete--dir-end': offset > 0,
      'swipe-delete--dir-start': offset < 0,
      'swipe-delete--start-full': startFullArmed,
      'swipe-delete--end-full': endFullArmed,
    }"
    :style="rootStyle"
    @wheel.capture="onWheel"
  >
    <div
      v-if="revealMode"
      class="swipe-delete__panel swipe-delete__panel--end"
      :class="{ 'swipe-delete__panel--on': showRevealPanel }"
      :style="{ width: `${Math.max(revealWidth, offset > 0 ? offset : 0)}px` }"
    >
      <button
        v-for="action in revealActions"
        :key="action.id"
        type="button"
        class="swipe-delete__btn"
        :class="`swipe-delete__btn--${action.tone ?? 'neutral'}`"
        :aria-label="action.label"
        @click.stop="onActionClick(action.id)"
      >
        <AppIcon :name="action.icon ?? icons.copy" size="1.15rem" />
        <span>{{ action.label }}</span>
      </button>
    </div>
    <div
      v-else-if="endEnabled"
      class="swipe-delete__panel swipe-delete__panel--end"
      :class="{
        'swipe-delete__panel--on': showEndAction || endFullArmed || open,
        'swipe-delete__panel--full': endFullArmed,
      }"
      :style="{ width: `${Math.max(endRailWidth, offset > 0 ? offset : 0)}px` }"
    >
      <button
        type="button"
        class="swipe-delete__btn swipe-delete__btn--danger swipe-delete__btn--primary"
        :aria-label="endLabelText"
        @click.stop="onEndActionClick"
      >
        <AppIcon :name="endIconName" size="1.15rem" />
        <span>{{ endLabelText }}</span>
      </button>
    </div>
    <div
      v-if="startRevealMode"
      class="swipe-delete__panel swipe-delete__panel--start"
      :class="{
        'swipe-delete__panel--on': showStartRevealPanel,
        'swipe-delete__panel--full': startFullArmed,
      }"
      :style="{
        width: `${Math.max(startRevealWidth, offset < 0 ? Math.abs(offset) : 0)}px`,
      }"
    >
      <button
        v-for="action in startRevealActions"
        :key="action.id"
        type="button"
        class="swipe-delete__btn"
        :class="[
          `swipe-delete__btn--${action.tone ?? 'neutral'}`,
          { 'swipe-delete__btn--primary': action.primary },
        ]"
        :aria-label="action.label"
        @click.stop="onActionClick(action.id)"
      >
        <AppIcon :name="action.icon ?? icons.copy" size="1.15rem" />
        <span>{{ action.label }}</span>
      </button>
    </div>
    <div
      v-else-if="startEnabled"
      class="swipe-delete__panel swipe-delete__panel--start"
      :class="{
        'swipe-delete__panel--on': showStartAction || startFullArmed || startOpen,
        'swipe-delete__panel--full': startFullArmed,
      }"
      :style="{ width: `${Math.max(startRailWidth, offset < 0 ? Math.abs(offset) : 0)}px` }"
    >
      <button
        type="button"
        class="swipe-delete__btn swipe-delete__btn--accent swipe-delete__btn--primary"
        :aria-label="startLabelText"
        @click.stop="onStartActionClick"
      >
        <AppIcon :name="startIconName" size="1.15rem" />
        <span>{{ startLabelText }}</span>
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
  --swipe-chip-radius: max(var(--app-radius-sm), calc(var(--swipe-nest-radius, var(--app-radius)) - 6px));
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
  flex: 0 0 var(--swipe-chip-width, 96px);
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  box-sizing: border-box;
  width: var(--swipe-chip-width, 96px);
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
    min-width 320ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 280ms cubic-bezier(0.22, 1, 0.36, 1),
    background-color 220ms ease,
    border-radius 220ms ease;
}

.swipe-delete--dragging .swipe-delete__btn {
  transition:
    background-color 180ms ease,
    flex-basis 280ms cubic-bezier(0.22, 1, 0.36, 1),
    width 280ms cubic-bezier(0.22, 1, 0.36, 1),
    min-width 280ms cubic-bezier(0.22, 1, 0.36, 1),
    padding 240ms cubic-bezier(0.22, 1, 0.36, 1),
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

.swipe-delete__btn--neutral {
  background: color-mix(in srgb, var(--app-muted) 42%, #5b6472);
  color: #fff;
}

.swipe-delete__panel--full {
  gap: 0;
}

.swipe-delete__panel--full .swipe-delete__btn:not(.swipe-delete__btn--primary) {
  flex-basis: 0;
  width: 0;
  padding-right: 0;
  padding-left: 0;
  opacity: 0;
  transform: scale(0.72);
  pointer-events: none;
  transition:
    opacity 140ms ease,
    width 260ms cubic-bezier(0.22, 1, 0.36, 1),
    flex-basis 260ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 180ms ease,
    padding 200ms ease;
}

.swipe-delete__panel--full .swipe-delete__btn--primary {
  flex: 1 1 auto;
  width: auto;
  transform: scale(1);
  opacity: 1;
}

.swipe-delete__panel--start.swipe-delete__panel--full .swipe-delete__btn--primary {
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
