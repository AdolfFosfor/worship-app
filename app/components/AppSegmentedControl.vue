<script setup lang="ts" generic="T extends string | null">
export type SegmentTone =
  | 'income'
  | 'expense'
  | 'danger'
  | 'success'
  | 'warn'
  | 'accent'

export type SegmentOption<V extends string | null = string> = {
  value: V
  label: string
  icon?: string
  /** Цвет активного пункта (доход/расход и т.п.) */
  tone?: SegmentTone
}

const props = defineProps<{
  modelValue: T
  options: SegmentOption<T>[]
  ariaLabel?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: T]
}>()

const trackEl = ref<HTMLElement | null>(null)
const thumbX = ref(0)
const thumbW = ref(0)
const thumbReady = ref(false)
const fadeLeft = ref(false)
const fadeRight = ref(false)

const activeTone = computed(
  () => props.options.find((o) => o.value === props.modelValue)?.tone,
)

const toneColorVar: Record<SegmentTone, string> = {
  income: 'var(--app-income)',
  expense: 'var(--app-expense)',
  danger: 'var(--app-danger)',
  success: 'var(--app-success)',
  warn: 'var(--app-warn)',
  accent: 'var(--app-accent-text)',
}

const rootStyle = computed(() => {
  const tone = activeTone.value
  if (!tone) {
    return undefined
  }
  return {
    '--seg-tone': toneColorVar[tone],
  }
})

let resizeObserver: ResizeObserver | null = null

function activeButton(): HTMLElement | null {
  const track = trackEl.value
  if (!track) {
    return null
  }
  const idx = props.options.findIndex((o) => o.value === props.modelValue)
  if (idx < 0) {
    return null
  }
  const items = track.querySelectorAll<HTMLElement>('[data-seg-item]')
  return items[idx] ?? null
}

function updateEdges() {
  const track = trackEl.value
  if (!track) {
    fadeLeft.value = false
    fadeRight.value = false
    return
  }
  const max = track.scrollWidth - track.clientWidth
  if (max <= 1) {
    fadeLeft.value = false
    fadeRight.value = false
    return
  }
  const left = track.scrollLeft
  fadeLeft.value = left > 1
  fadeRight.value = left < max - 1
}

function measure() {
  const btn = activeButton()
  if (!btn) {
    thumbReady.value = false
    return
  }
  thumbX.value = btn.offsetLeft
  thumbW.value = btn.offsetWidth
  thumbReady.value = true
  updateEdges()
}

function scrollActiveIntoView(smooth = false) {
  const track = trackEl.value
  const btn = activeButton()
  if (!track || !btn) {
    return
  }
  const left = btn.offsetLeft
  const right = left + btn.offsetWidth
  const viewLeft = track.scrollLeft
  const viewRight = viewLeft + track.clientWidth
  const pad = 12
  let next = viewLeft
  if (left - pad < viewLeft) {
    next = Math.max(0, left - pad)
  }
  else if (right + pad > viewRight) {
    next = right + pad - track.clientWidth
  }
  if (Math.abs(next - viewLeft) < 1) {
    updateEdges()
    return
  }
  track.scrollTo({
    left: next,
    behavior: smooth ? 'smooth' : 'auto',
  })
  requestAnimationFrame(updateEdges)
}

function select(value: T) {
  if (value === props.modelValue) {
    return
  }
  emit('update:modelValue', value)
}

watch(
  () =>
    [
      props.modelValue,
      props.options.map((o) => String(o.value)).join('|'),
      props.options.map((o) => o.label).join('|'),
    ] as const,
  async () => {
    await nextTick()
    measure()
    scrollActiveIntoView(true)
  },
  { flush: 'post' },
)

onMounted(async () => {
  await nextTick()
  measure()
  scrollActiveIntoView(false)
  const track = trackEl.value
  if (!track || typeof ResizeObserver === 'undefined') {
    return
  }
  resizeObserver = new ResizeObserver(() => {
    measure()
    scrollActiveIntoView(false)
  })
  resizeObserver.observe(track)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <div
    class="app-seg app-nest"
    :class="{
      'app-seg--toned': Boolean(activeTone),
      'app-seg--fade-left': fadeLeft,
      'app-seg--fade-right': fadeRight,
    }"
    :style="rootStyle"
  >
    <div
      ref="trackEl"
      class="app-seg__track"
      role="radiogroup"
      :aria-label="ariaLabel"
      @scroll.passive="updateEdges"
    >
      <span
        class="app-seg__thumb app-nest__inner"
        :class="{ 'app-seg__thumb--ready': thumbReady }"
        :style="{
          width: `${thumbW}px`,
          transform: `translateX(${thumbX}px)`,
        }"
        aria-hidden="true"
      />
      <button
        v-for="opt in options"
        :key="String(opt.value)"
        type="button"
        class="app-seg__item app-nest__inner"
        :class="{
          'app-seg__item--on': modelValue === opt.value,
          [`app-seg__item--${opt.tone}`]: Boolean(opt.tone) && modelValue === opt.value,
        }"
        data-seg-item
        role="radio"
        :aria-checked="modelValue === opt.value"
        @click="select(opt.value)"
      >
        <AppIcon
          v-if="opt.icon"
          :name="opt.icon"
          :size="15"
        />
        <span>{{ opt.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.app-seg {
  --app-nest-radius: var(--app-radius-lg);
  --app-nest-pad: 0.22rem;
  --app-nest-inner: max(
    0px,
    calc(var(--app-nest-radius) - var(--app-nest-pad))
  );
  --seg-fade: 1.15rem;
  /* Цвет «затухания» у края = трек, доведённый до непрозрачного на фоне страницы. */
  --seg-fade-solid: color-mix(in srgb, var(--app-ink) 10%, var(--app-bg));

  position: relative;
  width: 100%;
  /* Сильнее трек — иначе thumb (surface≈bg в TMA) почти не читается на мобиле. */
  background: color-mix(in srgb, var(--app-ink) 10%, transparent);
}

/*
  Фейд у краёв — градиентные накладки, а НЕ mask-image на всём контроле:
  в WebView Telegram маска на контейнере со скролл-треком и трансформируемым
  тамбом внутри ломала отрисовку активного пункта (подложка/текст сливались).
  Накладки масок не используют и на содержимое не влияют.
*/
.app-seg::before,
.app-seg::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 2;
  width: var(--seg-fade);
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--app-duration) var(--app-ease-out);
}

.app-seg::before {
  left: 0;
  background: linear-gradient(to right, var(--seg-fade-solid), transparent);
}

.app-seg::after {
  right: 0;
  background: linear-gradient(to left, var(--seg-fade-solid), transparent);
}

.app-seg--fade-left::before {
  opacity: 1;
}

.app-seg--fade-right::after {
  opacity: 1;
}

.app-seg__track {
  position: relative;
  display: flex;
  flex-wrap: nowrap;
  align-items: stretch;
  gap: var(--app-nest-pad);
  width: 100%;
  padding: 0;
  /*
    overflow клипает потомков по своему радиусу. Без nest-inner крайний
    thumb режется в квадрат — ломает концентрическое скругление у края.
  */
  border-radius: var(--app-nest-inner);
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}

.app-seg__track::-webkit-scrollbar {
  display: none;
}

.app-seg__thumb {
  position: absolute;
  inset-block: 0;
  left: 0;
  z-index: 0;
  background: var(--app-surface);
  /* Кольцо важнее тени: на мобильном WebView shadow часто «съедается». */
  box-shadow:
    0 1px 2px color-mix(in srgb, #000 14%, transparent),
    inset 0 0 0 1px color-mix(in srgb, var(--app-ink) 22%, transparent);
  opacity: 0;
  pointer-events: none;
  /* Без will-change: форсированный слой у тамба в WebView мог перекрыть текст. */
}

.app-seg--toned .app-seg__thumb {
  background: color-mix(in srgb, var(--seg-tone) 16%, var(--app-surface));
  box-shadow:
    0 1px 2px color-mix(in srgb, #000 14%, transparent),
    inset 0 0 0 1px color-mix(in srgb, var(--seg-tone) 36%, transparent);
}

.app-seg__thumb--ready {
  opacity: 1;
  transition:
    transform var(--app-duration-slow) var(--app-ease-out),
    width var(--app-duration-slow) var(--app-ease-out),
    opacity var(--app-duration-fast) ease,
    background-color var(--app-duration) ease,
    box-shadow var(--app-duration) ease;
}

.app-seg__item {
  position: relative;
  z-index: 1;
  display: inline-flex;
  flex: 1 0 auto;
  box-sizing: border-box;
  min-width: fit-content;
  min-height: 2rem;
  align-items: center;
  justify-content: center;
  gap: 0.32rem;
  margin: 0;
  padding: 0.28rem 0.75rem;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.15;
  text-align: center;
  white-space: nowrap;
  cursor: pointer;
  transition: color var(--app-duration) ease;
}

.app-seg__item .app-icon {
  flex-shrink: 0;
  color: currentColor;
}

.app-seg__item--on {
  color: var(--app-ink);
  font-weight: 750;
}

.app-seg__item--income.app-seg__item--on {
  color: var(--app-income);
}

.app-seg__item--expense.app-seg__item--on {
  color: var(--app-expense);
}

.app-seg__item--danger.app-seg__item--on {
  color: var(--app-danger);
}

.app-seg__item--success.app-seg__item--on {
  color: var(--app-success);
}

.app-seg__item--warn.app-seg__item--on {
  color: var(--app-warn);
}

.app-seg__item--accent.app-seg__item--on {
  color: var(--app-accent-text);
}

@media (prefers-reduced-motion: reduce) {
  .app-seg__thumb--ready {
    transition: none;
  }
}
</style>
