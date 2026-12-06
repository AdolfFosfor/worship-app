<script setup lang="ts">
import { icons } from '~/utils/icons'
import { formatKeyDisplay, transposeKeyLabel } from '~/utils/music/keys'

const { t } = useAppLocale()
const haptics = useHaptics()

const props = defineProps<{
  modelValue: string
  /** Оригинал песни — клик по значению сбрасывает к нему */
  original?: string | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const canReset = computed(() => {
  const orig = props.original?.trim()
  if (!orig) return false
  return props.modelValue !== orig
})

function shift(delta: number) {
  const next = transposeKeyLabel(props.modelValue, delta)
  if (next === props.modelValue) return
  emit('update:modelValue', next)
  haptics.tick()
}

function resetToOriginal() {
  const orig = props.original?.trim()
  if (!orig || orig === props.modelValue) return
  emit('update:modelValue', orig)
  haptics.tick()
}
</script>

<template>
  <div class="key-stepper">
    <button
      type="button"
      class="key-stepper__btn"
      :aria-label="t('keyStepper.ariaDown')"
      @click="shift(-1)"
    >
      <AppIcon :name="icons.minus" size="1.25rem" />
    </button>
    <button
      type="button"
      class="key-stepper__value"
      :class="{ 'key-stepper__value--reset': canReset }"
      :disabled="!canReset"
      :aria-label="canReset ? t('keyStepper.ariaReset', { key: formatKeyDisplay(original || '') }) : undefined"
      :title="canReset ? t('keyStepper.ariaReset', { key: formatKeyDisplay(original || '') }) : undefined"
      @click="resetToOriginal"
    >
      {{ formatKeyDisplay(modelValue) }}
    </button>
    <button
      type="button"
      class="key-stepper__btn"
      :aria-label="t('keyStepper.ariaUp')"
      @click="shift(1)"
    >
      <AppIcon :name="icons.plus" size="1.25rem" />
    </button>
  </div>
</template>

<style scoped>
.key-stepper {
  display: inline-flex;
  align-items: stretch;
  min-width: 8.5rem;
  min-height: 2.875rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-surface);
  overflow: hidden;
}

.key-stepper__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.75rem;
  flex-shrink: 0;
  border: 0;
  background: transparent;
  color: var(--app-accent-text);
  cursor: pointer;
  transition: background-color var(--app-duration) var(--app-ease);
}

.key-stepper__btn:hover {
  background: var(--app-hover);
}

.key-stepper__btn:active {
  background: var(--app-press);
}

.key-stepper__value {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-width: 3rem;
  padding: 0 0.35rem;
  border: 0;
  border-inline: 1px solid var(--app-border);
  border-radius: 0;
  background: transparent;
  text-align: center;
  font: inherit;
  font-weight: 700;
  font-size: 1rem;
  letter-spacing: -0.03em;
  color: var(--app-ink);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
  cursor: default;
}

.key-stepper__value:disabled {
  cursor: default;
}

.key-stepper__value--reset {
  color: var(--app-accent-text);
  cursor: pointer;
}

.key-stepper__value--reset:hover {
  background: var(--app-hover);
}

.key-stepper__value--reset:active {
  background: var(--app-press);
}
</style>
