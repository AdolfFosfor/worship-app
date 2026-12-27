<script setup lang="ts">
import { isDefaultSessionTitle } from '~~/shared/i18n/messages'
import { formatListDayParts } from '~/utils/dates'
import { icons } from '~/utils/icons'

const props = defineProps<{
  to: string
  title: string
  serviceDate: string
  draft?: boolean
  meta?: string
}>()

const { t, sessionTitle, locale } = useAppLocale()

const date = computed(() => formatListDayParts(props.serviceDate, locale.value))
const badge = computed(() => {
  if (props.draft) return t('setlists.draftBadge')
  return isDefaultSessionTitle(props.title) ? null : t('setlists.eventBadge')
})
</script>

<template>
  <NuxtLink :to="to" class="setlist-row app-press">
    <div class="setlist-row__date" aria-hidden="true">
      <span class="setlist-row__weekday">{{ date.weekday }}</span>
      <span class="setlist-row__day">{{ date.day }}</span>
    </div>
    <div class="setlist-row__main">
      <div class="setlist-row__title-line">
        <span class="setlist-row__title">{{ sessionTitle(title) }}</span>
        <span v-if="badge" class="setlist-row__badge" :class="{ 'setlist-row__badge--draft': draft }">
          {{ badge }}
        </span>
      </div>
      <span v-if="meta" class="setlist-row__meta">{{ meta }}</span>
    </div>
    <AppIcon :name="icons.chevronRight" class="setlist-row__chevron" size="1.05rem" />
  </NuxtLink>
</template>

<style scoped>
.setlist-row {
  display: grid;
  grid-template-columns: 2.15rem minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.7rem;
  min-height: 3.35rem;
  padding: 0.55rem var(--app-page-inline) 0.55rem 0.55rem;
  text-decoration: none;
  color: inherit;
}

.setlist-row__date {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.05rem;
  min-width: 0;
  line-height: 1.05;
}

.setlist-row__weekday {
  font-size: var(--app-text-2xs);
  font-weight: 650;
  letter-spacing: -0.01em;
  text-transform: lowercase;
  color: var(--app-muted);
}

.setlist-row__day {
  font-size: var(--app-text-lg);
  font-weight: 750;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
  color: var(--app-ink);
}

.setlist-row__main {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  min-width: 0;
}

.setlist-row__title-line {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.setlist-row__title {
  min-width: 0;
  font-size: var(--app-text-md);
  font-weight: 650;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.setlist-row__badge {
  flex-shrink: 0;
  padding: 0.12rem 0.4rem;
  border-radius: var(--app-control-radius);
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.setlist-row__badge--draft {
  background: color-mix(in srgb, var(--app-muted) 18%, transparent);
  color: var(--app-muted);
}

.setlist-row__meta {
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.setlist-row__chevron {
  flex-shrink: 0;
  color: var(--app-muted);
  opacity: 0.45;
}
</style>
