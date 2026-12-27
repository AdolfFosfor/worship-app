<script setup lang="ts">
import type { RepertoirePeriodKey } from '~~/shared/repertoire/thresholds'
import { REPERTOIRE_PERIODS, periodLabelKey } from '~/utils/repertoire/period'

const period = defineModel<RepertoirePeriodKey>({ required: true })
const { t } = useAppLocale()
</script>

<template>
  <div class="period-chips" role="tablist" :aria-label="t('repertoire.periodAria')">
    <button
      v-for="key in REPERTOIRE_PERIODS"
      :key="key"
      type="button"
      class="period-chips__chip"
      :class="{ 'period-chips__chip--on': period === key }"
      role="tab"
      :aria-selected="period === key"
      @click="period = key"
    >
      {{ t(periodLabelKey(key)) }}
    </button>
  </div>
</template>

<style scoped>
.period-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.period-chips__chip {
  min-height: 2rem;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-muted);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  cursor: pointer;
}

.period-chips__chip--on {
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
}
</style>
