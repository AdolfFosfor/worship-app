<script setup lang="ts">
import type { RepertoirePeriodKey } from '~~/shared/repertoire/thresholds'
import type { RepertoireSongSort, RepertoireSongStat } from '~~/shared/types'
import { periodLabelKey } from '~/utils/repertoire/period'
import { isStaleSong, staleTierOf } from '~/utils/repertoire/status'

const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const route = useRoute()
const { summary, songs, period, loadingSummary, loadingSongs, error, refreshAll, setPeriod } =
  useRepertoirePulse()
const { syncOnActivate: syncRepertoireOnActivate } = useRepertoirePulseRevision()

const pageReady = ref(Boolean(summary.value && songs.value))
const allQuery = ref('')
const allSort = ref<RepertoireSongSort>('plays')
const swipeHoldId = ref<string | null>(null)
const addToSetlist = ref<{ open: (songId: string) => Promise<void> } | null>(null)

function openAddToSetlist(songId: string) {
  if (!workspace.canEditSetlists) return
  swipeHoldId.value = songId
  void addToSetlist.value?.open(songId)
}

function sectionIdFromKey(section: unknown) {
  return section === 'stale' || section === 'new' || section === 'all'
    ? `repertoire-${section}`
    : null
}

/** Совпадает с таймингами restore в useShellScrollMemory + запас на дорисовку списков. */
const SECTION_SCROLL_RETRY_MS = [48, 120, 280, 480] as const
let sectionScrollToken = 0

function scrollToSection(id: string) {
  scrollShellToId(id, 'smooth')
}

function focusSectionFromQuery() {
  const id = sectionIdFromKey(route.query.section)
  if (!id) return

  const token = ++sectionScrollToken
  const run = (behavior: ScrollBehavior) => {
    if (token !== sectionScrollToken) return
    if (sectionIdFromKey(route.query.section) !== id) return
    if (!pageReady.value) return
    scrollShellToId(id, behavior)
  }

  void nextTick(() => {
    run('smooth')
    for (const ms of SECTION_SCROLL_RETRY_MS) {
      window.setTimeout(() => run('auto'), ms)
    }
  })
}

/** За всё время «новые» бессмысленны — не показываем. */
const showNewMetric = computed(() => period.value !== 'all')

const metrics = computed(() => {
  const data = summary.value
  if (!data) return []
  return [
    { key: 'all', value: data.uniqueSongs, label: t('repertoire.metricUnique') },
    ...(showNewMetric.value
      ? [{ key: 'new', value: data.newSongs, label: t('repertoire.metricNew') }]
      : []),
    { key: 'stale', value: data.staleCount, label: t('repertoire.metricStale') },
  ]
})

const byTitle = (a: RepertoireSongStat, b: RepertoireSongStat) => a.title.localeCompare(b.title)

const frequent = computed(() =>
  (songs.value ?? [])
    .filter((s) => s.executionCount > 0)
    .sort((a, b) => b.executionCount - a.executionCount || byTitle(a, b)),
)

const stale = computed(() =>
  (songs.value ?? [])
    .filter((s) => isStaleSong(s))
    .sort((a, b) => a.lastDate.localeCompare(b.lastDate) || byTitle(a, b)),
)

const newest = computed(() =>
  (songs.value ?? [])
    .filter((s) => s.isNewInPeriod)
    .sort((a, b) => b.firstDate.localeCompare(a.firstDate) || b.executionCount - a.executionCount),
)

const SORTS: Record<RepertoireSongSort, (a: RepertoireSongStat, b: RepertoireSongStat) => number> = {
  plays: (a, b) => b.totalAll - a.totalAll,
  last: (a, b) => b.lastDate.localeCompare(a.lastDate),
  first: (a, b) => a.firstDate.localeCompare(b.firstDate),
  title: byTitle,
}

const repertoireAll = computed(() => {
  const q = allQuery.value.trim().toLowerCase()
  const compare = SORTS[allSort.value]
  return (songs.value ?? [])
    .filter((s) => !q || s.title.toLowerCase().includes(q))
    .sort((a, b) => compare(a, b) || byTitle(a, b))
})

function staleBadge(song: RepertoireSongStat) {
  const tier = staleTierOf(song)
  return tier ? t(`repertoire.staleTier.${tier}`) : undefined
}

const newBadge = () => t('repertoire.badgeNew')

async function load(opts?: { quiet?: boolean }) {
  if (!opts?.quiet && !summary.value) pageReady.value = false
  try {
    await refreshAll()
    markRepertoireSynced()
  } catch {
    /* error in composable */
  } finally {
    pageReady.value = true
    // После fetch высота секций меняется — догоняем якорь из query
    if (sectionIdFromKey(route.query.section)) {
      await nextTick()
      focusSectionFromQuery()
    }
  }
}

async function onPeriod(next: RepertoirePeriodKey) {
  if (next === period.value) return
  pageReady.value = false
  try {
    await setPeriod(next)
    markRepertoireSynced()
  } catch {
    /* error in composable */
  } finally {
    pageReady.value = true
  }
}

const markRepertoireSynced = syncRepertoireOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))

watch(
  [pageReady, () => route.query.section],
  ([ready]) => {
    if (ready) focusSectionFromQuery()
  },
  { immediate: true },
)

onMounted(() => {
  void load()
})

const sortOptions = computed(() =>
  (Object.keys(SORTS) as RepertoireSongSort[]).map((value) => ({
    value,
    label: t(`repertoire.sort.${value}`),
  })),
)

useAppHeader(() => ({
  title: t('repertoire.title'),
  subtitle: t(periodLabelKey(period.value)),
}))
</script>

<template>
  <div class="app-page">
    <RepertoirePeriodChips :model-value="period" @update:model-value="onPeriod" />

    <template v-if="!pageReady && (loadingSummary || loadingSongs)">
      <AppSection :title="t('repertoire.sectionOverview')">
        <SkeletonPulseOverview />
      </AppSection>
      <AppSection :title="t('repertoire.sectionFrequent')">
        <SkeletonListRows :rows="5" />
      </AppSection>
    </template>
    <AppError v-else-if="error && !summary" :message="error" @retry="load" />

    <template v-else-if="summary">
      <AppSection :title="t('repertoire.sectionOverview')">
        <div class="pulse-overview app-panel">
          <div
            class="pulse-overview__metrics"
            :class="{ 'pulse-overview__metrics--cols-2': !showNewMetric }"
          >
            <button
              v-for="metric in metrics"
              :key="metric.key"
              type="button"
              class="pulse-overview__metric app-press"
              :class="`pulse-overview__metric--${metric.key}`"
              @click="scrollToSection(`repertoire-${metric.key}`)"
            >
              <span class="pulse-overview__value">{{ metric.value }}</span>
              <span class="pulse-overview__label">{{ metric.label }}</span>
            </button>
          </div>
        </div>
      </AppSection>

      <RepertoireSongSection
        name="Frequent"
        variant="frequent"
        :songs="frequent"
        :popularity-max="frequent[0]?.executionCount ?? 0"
        :swipe-add="workspace.canEditSetlists"
        :held-id="swipeHoldId"
        @add-to-setlist="openAddToSetlist"
      />

      <RepertoireSongSection
        id="repertoire-stale"
        name="Stale"
        variant="stale"
        :songs="stale"
        :badge="staleBadge"
        :swipe-add="workspace.canEditSetlists"
        :held-id="swipeHoldId"
        @add-to-setlist="openAddToSetlist"
      />

      <RepertoireSongSection
        v-if="showNewMetric"
        id="repertoire-new"
        name="New"
        :songs="newest"
        :badge="newBadge"
        :swipe-add="workspace.canEditSetlists"
        :held-id="swipeHoldId"
        @add-to-setlist="openAddToSetlist"
      />

      <AppSection id="repertoire-all" sticky :title="t('repertoire.sectionAll')">
        <div class="pulse-all-tools">
          <AppSearchInput v-model="allQuery" :placeholder="t('repertoire.searchPlaceholder')" />
          <Select
            v-model="allSort"
            :options="sortOptions"
            option-label="label"
            option-value="value"
            class="w-full"
          />
        </div>

        <AppEmptyState
          v-if="!repertoireAll.length"
          :title="t('repertoire.emptyAllTitle')"
          :description="t('repertoire.emptyAllDesc')"
        />
        <div v-else class="app-list-cards">
          <SongStatRow
            v-for="song in repertoireAll"
            :key="song.songId"
            :song="song"
            plays-mode="total"
            :swipe-add="workspace.canEditSetlists"
            :held="swipeHoldId === song.songId"
            @add-to-setlist="openAddToSetlist(song.songId)"
          />
        </div>
      </AppSection>
    </template>

    <AddToSetlistSheet ref="addToSetlist" @closed="swipeHoldId = null" />
  </div>
</template>

<style scoped>
.pulse-overview {
  padding: var(--app-space-3);
}

.pulse-overview__metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--app-space-2);
}

.pulse-overview__metrics--cols-2 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.pulse-overview__metric {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  min-width: 0;
  min-height: 4.1rem;
  padding: 0.65rem 0.45rem;
  border: 0;
  border-radius: var(--app-radius);
  background: var(--app-hover);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--app-border) 70%, transparent);
  font: inherit;
  text-align: center;
  cursor: pointer;
}

.pulse-overview__metric--all .pulse-overview__value {
  color: var(--app-ink);
}

.pulse-overview__metric--new .pulse-overview__value {
  color: var(--app-accent-text);
}

.pulse-overview__metric--stale .pulse-overview__value {
  color: var(--app-warn);
}

.pulse-overview__value {
  font-size: var(--app-text-xl);
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.pulse-overview__label {
  font-size: var(--app-text-2xs);
  font-weight: 600;
  line-height: 1.25;
  color: var(--app-muted);
  white-space: normal;
}

@media (max-width: 360px) {
  .pulse-overview__metric {
    min-height: 3.75rem;
    padding: 0.55rem 0.3rem;
  }

  .pulse-overview__value {
    font-size: var(--app-text-lg);
  }

  .pulse-overview__label {
    font-size: 0.62rem;
  }
}

.pulse-all-tools {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  margin-bottom: var(--app-space-2);
}
</style>
