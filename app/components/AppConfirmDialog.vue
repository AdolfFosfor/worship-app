<script setup lang="ts">
const request = useAppConfirmState()
const { t } = useAppLocale()
const haptics = useHaptics()

const visible = ref(false)

watch(request, (next) => {
  visible.value = Boolean(next)
})

function accept() {
  const current = request.value
  if (!visible.value || !current) return
  haptics.impact(current.danger ? 'heavy' : 'medium')
  visible.value = false
  void current.accept()
}

function reject() {
  visible.value = false
}

function onAfterLeave() {
  const current = request.value
  current?.onHide?.()
  if (request.value === current) request.value = null
}

useSheetEscape(visible, reject)
</script>

<template>
  <Teleport to=".app-shell" defer>
    <Transition name="app-top-sheet" :duration="300" @after-leave="onAfterLeave">
      <div v-if="visible && request" class="app-top-sheet app-confirm-sheet" role="presentation">
        <button
          type="button"
          class="app-top-sheet__mask"
          data-haptic="soft"
          :aria-label="t('common.close')"
          @click="reject"
        />

        <div
          class="app-top-sheet__panel"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="app-confirm-title"
          :aria-describedby="request.message ? 'app-confirm-message' : undefined"
        >
          <div class="app-confirm-sheet__body">
            <h2 id="app-confirm-title" class="app-confirm-sheet__title">{{ request.title }}</h2>

            <p v-if="request.message" id="app-confirm-message" class="app-confirm-sheet__message">
              {{ request.message }}
            </p>

            <div class="app-confirm-sheet__actions">
              <button type="button" class="app-confirm__btn app-confirm__btn--cancel" @click="reject">
                {{ t('common.cancel') }}
              </button>
              <button
                type="button"
                class="app-confirm__btn"
                data-haptic="off"
                :class="request.danger ? 'app-confirm__btn--danger' : 'app-confirm__btn--accent'"
                @click="accept"
              >
                {{ request.acceptLabel }}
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
  z-index: 60;
}

.app-confirm-sheet__body {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem var(--app-page-inline) max(1rem, var(--app-safe-bottom));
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

.app-confirm__btn {
  display: inline-flex;
  flex: 1 1 calc(50% - 0.25rem);
  align-items: center;
  justify-content: center;
  min-height: var(--app-touch-min);
  padding: 0.75rem 1rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  font: inherit;
  font-weight: 650;
  letter-spacing: -0.01em;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.app-confirm__btn--danger {
  background: var(--app-destructive);
  color: #fff;
}

.app-confirm__btn--accent {
  background: var(--app-accent);
  color: var(--app-accent-contrast, #fff);
}

.app-confirm__btn--cancel {
  background: var(--app-hover);
  color: var(--app-ink);
}
</style>
