<script setup lang="ts">
/**
 * Top-sheet как в Daylo: выезд сверху, safe-area на панели, dismiss закрывает model.
 */
defineOptions({ inheritAttrs: false })

const open = defineModel<boolean>('open', { default: false })

const props = withDefaults(
  defineProps<{
    title?: string
    /** aria-label диалога, если title пустой (без шапки) */
    ariaLabel?: string
    expanded?: boolean
    /** Подпись кнопки сохранения; null — без кнопки */
    confirmLabel?: string | null
    /** Выделенный хвост на кнопке (например тональность) */
    confirmBadge?: string | null
    confirmDisabled?: boolean
    dismissable?: boolean
  }>(),
  {
    title: '',
    ariaLabel: '',
    expanded: false,
    confirmLabel: null,
    confirmBadge: null,
    confirmDisabled: false,
    dismissable: true,
  },
)

const emit = defineEmits<{
  dismiss: []
  confirm: []
  'after-enter': []
  'after-leave': []
}>()

const { t } = useAppLocale()

/** Явная длительность: Vue смотрит только корень, анимируются дети. */
const SHEET_MS = 300

function onDismiss() {
  if (!open.value || !props.dismissable) return
  open.value = false
  emit('dismiss')
}

useSheetEscape(open, onDismiss)

const bodyEl = ref<HTMLElement | null>(null)
const fadeClass = useFlowScrollFade(bodyEl)
</script>

<template>
  <Teleport to=".app-shell" defer>
    <Transition
      name="app-top-sheet"
      :duration="SHEET_MS"
      @after-enter="emit('after-enter')"
      @after-leave="emit('after-leave')"
    >
      <div
        v-if="open"
        class="app-top-sheet"
        v-bind="$attrs"
        role="presentation"
      >
        <button
          type="button"
          class="app-top-sheet__mask"
          :data-haptic="dismissable ? 'soft' : 'off'"
          :aria-label="t('common.close')"
          @click="onDismiss"
        />
        <div
          class="app-top-sheet__panel"
          :class="{ 'app-top-sheet__panel--expanded': expanded }"
          role="dialog"
          aria-modal="true"
          :aria-label="title || ariaLabel || undefined"
        >
          <header v-if="title" class="app-top-sheet__head">
            <h2 class="app-top-sheet__title">{{ title }}</h2>
          </header>
          <div :class="fadeClass">
            <div ref="bodyEl" class="app-top-sheet__body">
              <slot />
            </div>
          </div>
          <footer v-if="confirmLabel" class="app-top-sheet__footer">
            <button
              type="button"
              class="app-top-sheet__confirm"
              :disabled="confirmDisabled"
              @click="emit('confirm')"
            >
              <span>{{ confirmLabel }}</span>
              <span
                v-if="confirmBadge"
                class="app-top-sheet__confirm-badge"
              >{{ confirmBadge }}</span>
            </button>
          </footer>
        </div>
        <div v-if="$slots.below" class="app-top-sheet__below">
          <slot name="below" />
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Не vh/dvh — при OS KB viewport сжимается и панель «схлопывается». */
.app-top-sheet__panel {
  max-height: min(26rem, calc(var(--app-frame-height, 100lvh) * 0.52));
}

.app-top-sheet__panel--expanded {
  max-height: min(88dvh, calc(var(--app-frame-height, 100lvh) * 0.82));
}

.app-top-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  gap: var(--app-space-3);
  padding: 1rem 1rem 0.5rem;
}

.app-top-sheet__title {
  margin: 0;
  min-width: 0;
  flex: 1;
  font-size: var(--app-text-lg);
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--app-ink);
  text-align: left;
}

.app-top-sheet__body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  flex: 1;
  min-height: 0;
  padding: 1rem;
  overflow: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.app-top-sheet__footer {
  flex-shrink: 0;
  padding: 0 1rem max(1rem, var(--app-safe-bottom));
}

.app-top-sheet__confirm {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 2.5rem;
  padding: 0.55rem 1rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  letter-spacing: -0.015em;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.app-top-sheet__confirm-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.1rem;
  min-height: 1.55rem;
  padding: 0.1rem 0.55rem;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--app-accent-contrast) 22%, transparent);
  color: var(--app-accent-contrast);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.app-top-sheet__below {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  padding:
    var(--app-space-3)
    calc(var(--app-safe-right) + var(--app-page-inline))
    max(var(--app-space-3), var(--app-safe-bottom))
    calc(var(--app-safe-left) + var(--app-page-inline));
  pointer-events: auto;
}

.app-top-sheet__confirm:disabled {
  opacity: 0.45;
  cursor: default;
}

/* :deep — поля/choices могут быть вложены в слот (не только top-level) */
.app-top-sheet__body :deep(.app-top-sheet__choices) {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  width: 100%;
  min-height: 0;
}

.app-top-sheet__body :deep(.app-top-sheet__field) {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.65rem 0.75rem;
  border: var(--app-hairline) solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  font-size: 16px;
  line-height: 1.35;
}

.app-top-sheet__body :deep(.app-top-sheet__form) {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  width: 100%;
  margin: 0;
}

.app-top-sheet__body :deep(.app-top-sheet__field--area) {
  flex: 1 1 auto;
  min-height: 10rem;
  height: 12rem;
  resize: none;
  -webkit-overflow-scrolling: touch;
}

.app-top-sheet__body :deep(.app-top-sheet__field--bpm) {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  letter-spacing: -0.02em;
  text-align: center;
}
</style>
