<script setup lang="ts">
import { errorMessage } from '~/utils/errors'
import type { RepertoireSongDetail } from '~~/shared/types'
import { groupByMonth } from '~/utils/dates'
import { formatSinceLast } from '~/utils/repertoire/status'

const route = useRoute()
const { t, locale, serviceDatePill } = useAppLocale()
const { fetchSongDetail, loadingDetail, period } = useRepertoirePulse()

const id = computed(() => String(route.params.id))
const detail = ref<RepertoireSongDetail | null>(null)
const error = ref<string | null>(null)
const ready = ref(false)

async function load(opts?: { quiet?: boolean }) {
  if (!opts?.quiet) ready.value = false
  error.value = null
  try {
    detail.value = await fetchSongDetail(id.value)
    if (!detail.value) error.value = t('songs.notFound')
  } catch (e) {
    error.value = errorMessage(e, t('common.error'))
  } finally {
    ready.value = true
  }
}

useAppPullRefresh(() => load({ quiet: true }))

onMounted(() => {
  void load()
})

watch(id, () => {
  void load()
})

const sinceLabel = computed(() =>
  detail.value?.lastDate ? formatSinceLast(detail.value.lastDate, t) : null,
)

const historyGroups = computed(() => groupByMonth(detail.value?.performances ?? [], locale.value))

useAppHeader(() => ({
  title: detail.value?.title ?? t('repertoire.title'),
  subtitle: detail.value ? t('repertoire.songAnalytics') : null,
}))
</script>

<template>
  <div class="app-page">
    <AppLoading v-if="!ready || loadingDetail" />
    <AppError v-else-if="error" :message="error" @retry="load" />

    <template v-else-if="detail">
      <section class="song-pulse__stats app-panel">
        <div class="song-pulse__metric">
          <span class="song-pulse__value">{{ detail.totalAll }}</span>
          <span class="song-pulse__label">{{ t('repertoire.metricPlays') }}</span>
        </div>
        <div class="song-pulse__metric">
          <span class="song-pulse__value song-pulse__value--sm">
            {{ detail.firstDate ? serviceDatePill(detail.firstDate) : '—' }}
          </span>
          <span class="song-pulse__label">{{ t('repertoire.firstPlayed') }}</span>
        </div>
        <div class="song-pulse__metric">
          <span class="song-pulse__value song-pulse__value--sm">
            {{ detail.lastDate ? serviceDatePill(detail.lastDate) : '—' }}
          </span>
          <span class="song-pulse__label">{{ t('repertoire.lastPlayedShort') }}</span>
        </div>
        <p v-if="sinceLabel" class="song-pulse__since">{{ sinceLabel }}</p>
      </section>

      <AppSection v-if="detail.totalAll > 0" :title="t('repertoire.sectionDynamics')">
        <RepertoirePeriodChips v-model="period" class="song-pulse__periods" />
        <div class="app-panel song-pulse__dyn">
          <p class="song-pulse__dyn-caption">{{ t('repertoire.dynamicsCaption') }}</p>
          <SongMonthlyBars
            :monthly="detail.monthly"
            :period="period"
            :first-date="detail.firstDate"
          />
        </div>
      </AppSection>

      <AppSection :title="t('repertoire.sectionHistory')">
        <AppEmptyState
          v-if="!detail.performances.length"
          :title="t('repertoire.emptyHistoryTitle')"
          :description="t('repertoire.emptyHistoryDesc')"
        />
        <div v-else class="song-pulse__history">
          <section
            v-for="group in historyGroups"
            :key="group.key"
            class="song-pulse__history-group"
          >
            <h3 class="song-pulse__history-month">{{ group.label }}</h3>
            <div class="app-list-cards">
              <SetlistRow
                v-for="play in group.items"
                :key="`${play.setlistId}-${play.serviceDate}`"
                :to="`/setlists/${play.setlistId}?from=/repertoire/songs/${detail.songId}`"
                :title="play.setlistTitle"
                :service-date="play.serviceDate"
              />
            </div>
          </section>
        </div>
      </AppSection>

      <div class="song-pulse__footer">
        <NuxtLink :to="`/songs/${detail.songId}?from=/repertoire`" class="app-cta app-cta--ghost">
          {{ t('repertoire.openSong') }}
        </NuxtLink>
      </div>
    </template>
  </div>
</template>

<style scoped>
.song-pulse__stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--app-space-3);
  padding: var(--app-page-inline);
}

.song-pulse__metric {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  min-width: 0;
}

.song-pulse__value {
  font-size: var(--app-text-2xl);
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  color: var(--app-ink);
}

.song-pulse__value--sm {
  font-size: var(--app-text-md);
  font-weight: 700;
}

.song-pulse__label {
  font-size: var(--app-text-2xs);
  font-weight: 600;
  color: var(--app-muted);
}

.song-pulse__since {
  grid-column: 1 / -1;
  margin: 0;
  font-size: var(--app-text-sm);
  font-weight: 550;
  color: var(--app-accent-text);
}

.song-pulse__periods {
  margin-bottom: var(--app-space-2);
}

.song-pulse__dyn {
  padding: var(--app-space-3) var(--app-page-inline) var(--app-space-3);
}

.song-pulse__dyn-caption {
  margin: 0 0 var(--app-space-1);
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
}

.song-pulse__history {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
}

.song-pulse__history-group {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.song-pulse__history-month {
  margin: 0;
  padding-inline: var(--app-space-1);
  font-size: var(--app-text-sm);
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--app-section-header);
}

.song-pulse__footer {
  margin-top: auto;
  padding-top: var(--app-space-2);
}

.song-pulse__footer .app-cta {
  width: 100%;
}
</style>
