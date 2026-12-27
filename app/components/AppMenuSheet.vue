<script setup lang="ts">
/** Top-sheet меню (как в Daylo): без chrome-заголовка, список карточек в слоте. */
const open = defineModel<boolean>('open', { default: false })

defineProps<{
  /** Подпись для a11y (визуального заголовка нет) */
  label: string
  /** Плотнее padding body (меню с группами) */
  compact?: boolean
}>()

const { t } = useAppLocale()
const bodyEl = ref<HTMLElement | null>(null)
const fadeClass = useFlowScrollFade(bodyEl)

useSheetEscape(open, () => {
  open.value = false
})
</script>

<template>
  <Teleport to=".app-shell" defer>
    <Transition name="app-top-sheet" :duration="300">
      <div v-if="open" class="app-top-sheet" role="presentation">
        <button
          type="button"
          class="app-top-sheet__mask"
          data-haptic="soft"
          :aria-label="t('common.close')"
          @click="open = false"
        />

        <div class="app-top-sheet__panel" role="dialog" aria-modal="true" :aria-label="label">
          <div :class="fadeClass">
            <div ref="bodyEl" class="app-menu-sheet__body" :class="{ 'app-menu-sheet__body--compact': compact }">
              <slot />
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.app-menu-sheet__body {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 1rem var(--app-page-inline) max(1rem, var(--app-safe-bottom));
}

.app-menu-sheet__body--compact {
  padding-top: 0.75rem;
  padding-bottom: max(0.85rem, var(--app-safe-bottom));
}
</style>
