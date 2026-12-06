<script setup lang="ts">
/**
 * Top-sheet меню (как в Daylo): без chrome-заголовка, список карточек в слоте.
 * Absolute overlay — safe-area на панели явно.
 */
defineOptions({ inheritAttrs: false })

const open = defineModel<boolean>('open', { default: false })

const props = withDefaults(
  defineProps<{
    /** Подпись для a11y (визуального заголовка нет) */
    label?: string
    dismissable?: boolean
    /** Плотнее padding body (меню с группами) */
    compact?: boolean
  }>(),
  {
    label: '',
    dismissable: true,
    compact: false,
  },
)

const { t } = useAppLocale()

const dialogLabel = computed(() => props.label || undefined)

/** Явная длительность: Vue смотрит только корень, а анимируются дети. */
const SHEET_MS = 300

function close() {
  open.value = false
}

function onBackdrop() {
  if (props.dismissable) close()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value && props.dismissable) {
    event.preventDefault()
    close()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to=".app-shell" defer>
    <Transition name="app-menu-sheet" :duration="SHEET_MS">
      <div
        v-if="open"
        class="app-top-sheet app-menu-sheet"
        v-bind="$attrs"
        role="presentation"
      >
        <button
          type="button"
          class="app-menu-sheet__backdrop"
          :aria-label="t('common.close')"
          @click="onBackdrop"
        />

        <div
          class="app-menu-sheet__panel"
          role="dialog"
          aria-modal="true"
          :aria-label="dialogLabel"
        >
          <div
            class="app-menu-sheet__body"
            :class="{ 'app-menu-sheet__body--compact': compact }"
          >
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.app-menu-sheet {
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  pointer-events: none;
}

.app-menu-sheet__backdrop {
  position: absolute;
  inset: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: color-mix(in srgb, #000 48%, transparent);
  cursor: pointer;
  pointer-events: auto;
}

.app-menu-sheet__panel {
  position: relative;
  z-index: 1;
  display: flex;
  width: 100%;
  max-height: min(88dvh, 40rem);
  flex-direction: column;
  pointer-events: auto;
  background: var(--app-surface);
  color: var(--app-ink);
  border: none;
  border-radius: 0 0 var(--app-radius-xl) var(--app-radius-xl);
  overflow: hidden;
  box-shadow: 0 12px 40px color-mix(in srgb, #000 28%, transparent);
  /* Absolute overlay ignores shell padding — keep TMA fullscreen insets here */
  padding-top: var(--app-safe-top);
  padding-right: var(--app-safe-right);
  padding-left: var(--app-safe-left);
  overscroll-behavior: contain;
  will-change: transform;
}

.app-menu-sheet__body {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 1rem var(--app-page-inline);
  padding-bottom: max(1rem, var(--app-safe-bottom));
}

.app-menu-sheet__body--compact {
  padding-top: 0.75rem;
  padding-bottom: max(0.85rem, var(--app-safe-bottom));
}

.app-menu-sheet-enter-active .app-menu-sheet__backdrop,
.app-menu-sheet-leave-active .app-menu-sheet__backdrop {
  transition: opacity 0.3s ease;
}

.app-menu-sheet-enter-from .app-menu-sheet__backdrop,
.app-menu-sheet-leave-to .app-menu-sheet__backdrop {
  opacity: 0;
}

.app-menu-sheet-enter-active .app-menu-sheet__panel,
.app-menu-sheet-leave-active .app-menu-sheet__panel {
  transition: transform 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}

.app-menu-sheet-enter-from .app-menu-sheet__panel,
.app-menu-sheet-leave-to .app-menu-sheet__panel {
  transform: translateY(-100%);
}

@media (prefers-reduced-motion: reduce) {
  .app-menu-sheet-enter-active .app-menu-sheet__backdrop,
  .app-menu-sheet-leave-active .app-menu-sheet__backdrop,
  .app-menu-sheet-enter-active .app-menu-sheet__panel,
  .app-menu-sheet-leave-active .app-menu-sheet__panel {
    transition: none;
  }
}
</style>
