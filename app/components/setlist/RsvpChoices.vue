<script setup lang="ts">
import type { SetlistRsvpStatus } from '~~/shared/types'

const STATUSES: SetlistRsvpStatus[] = ['yes', 'maybe', 'no']

defineProps<{
  value: SetlistRsvpStatus | null
  disabled: boolean
}>()

const emit = defineEmits<{ select: [status: SetlistRsvpStatus] }>()
const { t } = useAppLocale()
</script>

<template>
  <div class="rsvp-choices" role="radiogroup" :aria-label="t('setlist.rsvp.yourStatus')">
    <button
      v-for="status in STATUSES"
      :key="status"
      type="button"
      class="rsvp-choices__item"
      :class="[`rsvp-choices__item--${status}`, { 'rsvp-choices__item--on': value === status }]"
      role="radio"
      :aria-checked="value === status"
      :disabled="disabled"
      @click="emit('select', status)"
    >
      {{ t(`setlist.rsvp.${status}`) }}
    </button>
  </div>
</template>

<style scoped>
.rsvp-choices {
  display: flex;
  gap: var(--app-space-2);
}

.rsvp-choices__item {
  flex: 1;
  min-height: 2.4rem;
  padding: 0.45rem 0.55rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-control-radius);
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.rsvp-choices__item:disabled {
  opacity: 0.65;
}

.rsvp-choices__item--yes {
  --rsvp-tone: var(--app-success);
}

.rsvp-choices__item--maybe {
  --rsvp-tone: var(--app-warn);
}

.rsvp-choices__item--no {
  --rsvp-tone: var(--app-danger);
}

.rsvp-choices__item--on {
  border-color: color-mix(in srgb, var(--rsvp-tone) 45%, var(--app-border));
  background: color-mix(in srgb, var(--rsvp-tone) 16%, transparent);
  color: var(--rsvp-tone);
}
</style>
