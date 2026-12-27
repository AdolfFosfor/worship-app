<script setup lang="ts" generic="T extends string">
const model = defineModel<T>({ required: true })

const props = defineProps<{
  options: { value: T, label: string }[]
  ariaLabel?: string
}>()

const trackEl = ref<HTMLElement | null>(null)
const thumb = ref<{ x: number, w: number } | null>(null)
const { fadeStart, fadeEnd, updateEdges } = useScrollEdges(trackEl)

function activeButton(): HTMLElement | undefined {
  const idx = props.options.findIndex((o) => o.value === model.value)
  return trackEl.value?.querySelectorAll<HTMLElement>('.app-seg__item')[idx]
}

function measure() {
  const btn = activeButton()
  thumb.value = btn ? { x: btn.offsetLeft, w: btn.offsetWidth } : null
  updateEdges()
}

function scrollActiveIntoView(behavior: ScrollBehavior) {
  const track = trackEl.value
  const btn = activeButton()
  if (!track || !btn) return
  const pad = 12
  const left = btn.offsetLeft - pad
  const right = btn.offsetLeft + btn.offsetWidth + pad
  const viewLeft = track.scrollLeft
  let next = viewLeft
  if (left < viewLeft) next = Math.max(0, left)
  else if (right > viewLeft + track.clientWidth) next = right - track.clientWidth
  if (Math.abs(next - viewLeft) >= 1) track.scrollTo({ left: next, behavior })
  requestAnimationFrame(updateEdges)
}

function layout(behavior: ScrollBehavior) {
  measure()
  scrollActiveIntoView(behavior)
}

watch(
  () => [model.value, props.options.map((o) => `${o.value}:${o.label}`).join('|')],
  () => layout('smooth'),
  { flush: 'post' },
)
onMounted(() => layout('auto'))
useResizeObserver(trackEl, () => layout('auto'))
</script>

<template>
  <div
    class="app-seg app-nest"
    :class="{ 'app-seg--fade-left': fadeStart, 'app-seg--fade-right': fadeEnd }"
  >
    <div ref="trackEl" class="app-seg__track" role="radiogroup" :aria-label="ariaLabel">
      <span
        class="app-seg__thumb app-nest__inner"
        :class="{ 'app-seg__thumb--ready': thumb }"
        :style="{ width: `${thumb?.w ?? 0}px`, transform: `translateX(${thumb?.x ?? 0}px)` }"
        aria-hidden="true"
      />
      <button
        v-for="opt in options"
        :key="opt.value"
        type="button"
        class="app-seg__item app-nest__inner"
        :class="{ 'app-seg__item--on': model === opt.value }"
        role="radio"
        :aria-checked="model === opt.value"
        @click="model = opt.value"
      >
        {{ opt.label }}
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

.app-seg__thumb--ready {
  opacity: 1;
  transition:
    transform var(--app-duration-slow) var(--app-ease-out),
    width var(--app-duration-slow) var(--app-ease-out),
    opacity var(--app-duration-fast) ease;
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

.app-seg__item--on {
  color: var(--app-ink);
  font-weight: 750;
}

@media (prefers-reduced-motion: reduce) {
  .app-seg__thumb--ready {
    transition: none;
  }
}
</style>
