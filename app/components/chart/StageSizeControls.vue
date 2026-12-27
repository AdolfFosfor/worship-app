<script setup lang="ts">
import { icons } from '~/utils/icons'

const { t } = useAppLocale()
const { canDecrease, canIncrease, decrease, increase } = useStageChordSize()
</script>

<template>
  <div
    class="stage-size"
    data-haptic="off"
    role="group"
    :aria-label="t('stage.ariaSize')"
  >
    <button
      type="button"
      class="stage-size__btn"
      :disabled="!canDecrease"
      :aria-label="t('stage.ariaSizeDecrease')"
      @click="decrease"
    >
      <AppIcon :name="icons.minus" size="1.15rem" />
    </button>
    <button
      type="button"
      class="stage-size__btn"
      :disabled="!canIncrease"
      :aria-label="t('stage.ariaSizeIncrease')"
      @click="increase"
    >
      <AppIcon :name="icons.plus" size="1.15rem" />
    </button>
  </div>
</template>

<style scoped>
.stage-size {
  display: inline-flex;
  align-items: stretch;
  justify-self: start;
  min-height: 2.5rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-control-radius);
  background: var(--app-surface);
  overflow: hidden;
}

.stage-size__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  outline: none;
  background: transparent;
  color: var(--app-accent-text);
  cursor: pointer;
  transition: background-color var(--app-duration) var(--app-ease);
}

.stage-size__btn + .stage-size__btn {
  border-left: 1px solid var(--app-border);
}

@media (hover: hover) and (pointer: fine) {
  .stage-size__btn:hover:not(:disabled) {
    background: var(--app-hover);
  }
}

.stage-size__btn:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
