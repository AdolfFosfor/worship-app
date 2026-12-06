<script setup lang="ts">
/** Как у AppTopSheet / Daylo — явная длительность, анимируются дети. */
const SHEET_MS = 300

const { state } = useAppConfirmBus()
const { t } = useAppLocale()
const haptics = useHaptics()

const visible = ref(false)

const confirmation = computed(() => state.value.request)

const header = computed(() => confirmation.value?.header)
const message = computed(() => confirmation.value?.message ?? '')

const acceptLabel = computed(
  () => confirmation.value?.acceptLabel || t('common.confirm'),
)
const rejectLabel = computed(
  () => confirmation.value?.rejectLabel || t('common.cancel'),
)
const acceptClass = computed(
  () => confirmation.value?.acceptClass || 'app-confirm__btn--danger',
)

watch(
  () => state.value.nonce,
  () => {
    visible.value = Boolean(state.value.request)
  },
)

function accept() {
  if (!visible.value) return
  const fn = confirmation.value?.accept
  const danger = acceptClass.value.includes('danger')
  haptics.impact(danger ? 'heavy' : 'medium')
  visible.value = false
  fn?.()
}

function reject() {
  if (!visible.value) return
  const fn = confirmation.value?.reject
  visible.value = false
  fn?.()
}

function onAfterLeave() {
  const current = state.value.request
  current?.onHide?.()
  if (state.value.request === current) {
    state.value = {
      nonce: state.value.nonce + 1,
      request: null,
    }
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && visible.value) {
    event.preventDefault()
    reject()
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
    <Transition
      name="app-confirm-sheet"
      :duration="SHEET_MS"
      @after-leave="onAfterLeave"
    >
      <div
        v-if="visible && confirmation"
        class="app-top-sheet app-confirm-sheet"
        role="presentation"
      >
        <button
          type="button"
          class="app-confirm-sheet__backdrop"
          :aria-label="t('common.close')"
          @click="reject"
        />

        <div
          class="app-confirm-sheet__panel"
          role="alertdialog"
          aria-modal="true"
          :aria-labelledby="header ? 'app-confirm-title' : undefined"
          :aria-describedby="message ? 'app-confirm-message' : undefined"
        >
          <div class="app-confirm-sheet__body">
            <h2
              v-if="header"
              id="app-confirm-title"
              class="app-confirm-sheet__title"
            >
              {{ header }}
            </h2>

            <p
              v-if="message"
              id="app-confirm-message"
              class="app-confirm-sheet__message"
            >
              {{ message }}
            </p>

            <div class="app-confirm-sheet__actions">
              <button
                type="button"
                class="app-confirm__btn app-confirm__btn--cancel"
                @click="reject"
              >
                {{ rejectLabel }}
              </button>
              <button
                type="button"
                class="app-confirm__btn"
                :class="acceptClass"
                @click="accept"
              >
                {{ acceptLabel }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.app-confirm-sheet {
  position: absolute;
  inset: 0;
  z-index: 60;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  pointer-events: none;
}

.app-confirm-sheet__backdrop {
  position: absolute;
  inset: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: color-mix(in srgb, #000 48%, transparent);
  cursor: pointer;
  pointer-events: auto;
}

.app-confirm-sheet__panel {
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
  padding-top: var(--app-safe-top);
  padding-right: var(--app-safe-right);
  padding-left: var(--app-safe-left);
  overscroll-behavior: contain;
  will-change: transform;
}

.app-confirm-sheet__body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem var(--app-page-inline);
  padding-bottom: max(1rem, var(--app-safe-bottom));
}

.app-confirm-sheet__title {
  margin: 0;
  font-size: var(--app-text-lg);
  font-weight: 650;
  letter-spacing: -0.015em;
  color: var(--app-ink);
}

.app-confirm-sheet__message {
  margin: 0;
  color: var(--app-muted);
  font-size: var(--app-text-md);
  line-height: 1.45;
}

.app-confirm-sheet__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.app-confirm-sheet__actions :deep(.app-confirm__btn),
.app-confirm-sheet__actions .app-confirm__btn {
  flex: 1 1 calc(50% - 0.25rem);
}

.app-confirm-sheet-enter-active .app-confirm-sheet__backdrop,
.app-confirm-sheet-leave-active .app-confirm-sheet__backdrop {
  transition: opacity 0.3s ease;
}

.app-confirm-sheet-enter-from .app-confirm-sheet__backdrop,
.app-confirm-sheet-leave-to .app-confirm-sheet__backdrop {
  opacity: 0;
}

.app-confirm-sheet-enter-active .app-confirm-sheet__panel,
.app-confirm-sheet-leave-active .app-confirm-sheet__panel {
  transition: transform 0.3s cubic-bezier(0.32, 0.72, 0, 1);
}

.app-confirm-sheet-enter-from .app-confirm-sheet__panel,
.app-confirm-sheet-leave-to .app-confirm-sheet__panel {
  transform: translateY(-100%);
}

@media (prefers-reduced-motion: reduce) {
  .app-confirm-sheet-enter-active .app-confirm-sheet__backdrop,
  .app-confirm-sheet-leave-active .app-confirm-sheet__backdrop,
  .app-confirm-sheet-enter-active .app-confirm-sheet__panel,
  .app-confirm-sheet-leave-active .app-confirm-sheet__panel {
    transition: none;
  }
}
</style>

<style>
/* Кнопки confirm живут в scoped-панели — общие токены из layout */
.app-confirm-sheet .app-confirm__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--app-touch-min);
  padding: 0.75rem 1rem;
  border-radius: var(--app-radius-lg);
  border: 0;
  font: inherit;
  font-weight: 650;
  letter-spacing: -0.01em;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.app-confirm-sheet .app-confirm__btn--danger {
  background: var(--app-destructive);
  color: #fff;
}

.app-confirm-sheet .app-confirm__btn--accent {
  background: var(--app-accent);
  color: var(--app-accent-contrast, #fff);
}

.app-confirm-sheet .app-confirm__btn--cancel {
  background: var(--app-hover);
  color: var(--app-ink);
}
</style>
