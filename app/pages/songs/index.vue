<script setup lang="ts">
import type { Song } from '~~/shared/types'
import {
  emptySongLibraryFilters,
  libraryFiltersCount,
  type SongLibraryFilters,
} from '~~/shared/songs/library'
import { icons } from '~/utils/icons'
import { songDisplaySoundingKey, songMetaLine } from '~/utils/music/displayMode'

const workspace = useWorkspaceStore()
const { t, tCount } = useAppLocale()
const { songs, facets, loading, error, fetchSongs, fetchLibraryFacets, deleteSong } = useSongs()
const { syncOnActivate: syncSongsOnActivate } = useSongsRevision()
const { showError, showSuccess } = useAppToast()
const { requireDanger } = useAppConfirm()
const swipeHoldId = ref<string | null>(null)
const addToSetlist = ref<{ open: (songId: string) => Promise<void> } | null>(null)

function songMeta(song: Song) {
  return songMetaLine(song, songDisplaySoundingKey(song, workspace.baktishtStyle))
}

const query = ref('')
const filters = ref<SongLibraryFilters>(emptySongLibraryFilters())
const filtersOpen = ref(false)

const filterCount = computed(() => libraryFiltersCount(filters.value))
const filtersActive = computed(() => filterCount.value > 0)
const searchActive = computed(() => query.value.trim().length > 0)
/** В пустой библиотеке без поиска/фильтров мета и кнопка фильтров скрыты. */
const hasLibraryContext = computed(
  () => songs.value.length > 0 || filtersActive.value || searchActive.value,
)

const foundLabel = computed(() => tCount('setlists.songsCount', songs.value.length))

const filterGroups = useSongFilterGroups()

const activeFilters = computed(() =>
  filterGroups.flatMap(({ field, kind, label }) =>
    (filters.value[field] as string[]).map((value) => ({
      id: `${kind}:${value}`,
      field,
      kind,
      value,
      label: label(value),
    })),
  ),
)

function removeFilter(chip: (typeof activeFilters.value)[number]) {
  const current = filters.value
  filters.value = {
    ...current,
    [chip.field]: (current[chip.field] as string[]).filter((item) => item !== chip.value),
  }
}

function resetFilters() {
  filters.value = emptySongLibraryFilters()
}

async function load(opts?: { quiet?: boolean }) {
  try {
    const params = { search: query.value, filters: filters.value }
    if (opts?.quiet) {
      await fetchSongs(params, { quiet: true })
      void fetchLibraryFacets()
    } else {
      await Promise.all([fetchSongs(params), fetchLibraryFacets()])
    }
    markSongsSynced()
    // Список рисуется после fetch — догоняем сохранённый scrollTop
    if (!opts?.quiet) {
      await nextTick()
      requestShellScrollRestore()
    }
  } catch {
    /* ошибка уже в composable */
  }
}

const debouncedSearch = useDebounceFn(() => void load(), 250)

watch(query, () => void debouncedSearch())
watch(filters, () => void load())

const markSongsSynced = syncSongsOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))

function confirmDeleteSong(song: Song) {
  if (!workspace.canEditSongs) return
  swipeHoldId.value = song.id
  requireDanger({
    title: t('songs.deleteConfirmTitle'),
    message: t('songs.deleteConfirmMessage'),
    accept: async () => {
      try {
        await deleteSong(song.id)
        showSuccess(t('common.deleted'))
      } catch (e) {
        showError(e, 'common.deleteFailed')
      }
    },
    onHide: () => {
      if (swipeHoldId.value === song.id) swipeHoldId.value = null
    },
  })
}

function openAddToSetlist(song: Song) {
  if (!workspace.canEditSetlists) return
  swipeHoldId.value = song.id
  void addToSetlist.value?.open(song.id)
}

const {
  limit: songsRevealLimit,
  hasMore: songsHasMore,
  sentinel: songsRevealSentinel,
  reset: resetSongsReveal,
} = useShellRevealWindow(() => songs.value.length, 58)

const visibleSongs = computed(() => songs.value.slice(0, songsRevealLimit.value))

watch([query, filters], resetSongsReveal, { deep: true })

useAppHeader(() => ({
  title: t('songs.title'),
}))

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="app-page">
    <AppHeaderTrailing>
      <NuxtLink
        to="/repertoire"
        class="app-header-action"
        :aria-label="t('songs.ariaPulse')"
      >
        <AppIcon :name="icons.pulse" />
      </NuxtLink>
      <Transition name="header-action">
        <button
          v-if="hasLibraryContext"
          key="songs-filter"
          type="button"
          class="app-header-action songs-filter-action"
          :class="{ 'songs-filter-action--on': filtersActive }"
          :aria-label="t('songs.filters')"
          :aria-expanded="filtersOpen"
          @click="filtersOpen = true"
        >
          <AppIcon :name="icons.filter" />
          <Transition name="header-action-badge">
            <span
              v-if="filterCount"
              :key="filterCount"
              class="songs-filter-action__count"
            >{{ filterCount }}</span>
          </Transition>
        </button>
      </Transition>
      <NuxtLink
        v-if="workspace.canEditSongs"
        to="/songs/new"
        class="app-header-action"
        :aria-label="t('songs.ariaAdd')"
      >
        <AppIcon :name="icons.add" />
      </NuxtLink>
    </AppHeaderTrailing>

    <div class="songs-toolbar">
      <AppSearchInput v-model="query" :placeholder="t('songs.searchPlaceholder')" />

      <div v-if="hasLibraryContext" class="songs-meta">
        <span>{{ foundLabel }}</span>
        <button
          v-if="filtersActive"
          type="button"
          class="songs-reset"
          @click="resetFilters"
        >
          {{ t('songs.reset') }}
        </button>
      </div>

      <div v-if="activeFilters.length" class="songs-active app-chip-row">
        <button
          v-for="chip in activeFilters"
          :key="chip.id"
          type="button"
          class="songs-active__chip"
          data-haptic="tick"
          :class="`app-tone--${chip.kind}`"
          :aria-label="t('songs.removeFilter', { label: chip.label })"
          @click="removeFilter(chip)"
        >
          <span>{{ chip.label }}</span>
          <AppIcon :name="icons.close" size="0.85rem" />
        </button>
      </div>
    </div>

    <SkeletonListRows v-if="loading && !songs.length" :rows="8" />
    <AppError v-else-if="error" :message="error" @retry="load" />
    <AppEmptyState
      v-else-if="!songs.length && !filtersActive && !searchActive"
      :title="t('songs.emptyTitle')"
      :description="t('songs.emptyDesc')"
    >
      <template v-if="workspace.canEditSongs" #action>
        <NuxtLink to="/songs/new" class="app-cta">{{ t('common.add') }}</NuxtLink>
      </template>
    </AppEmptyState>
    <AppEmptyState
      v-else-if="!songs.length"
      :title="t('songs.emptyFilteredTitle')"
      :description="t('songs.emptyFilteredDesc')"
    >
      <template v-if="filtersActive" #action>
        <button type="button" class="app-cta" @click="resetFilters">
          {{ t('songs.reset') }}
        </button>
      </template>
    </AppEmptyState>
    <template v-else>
      <div class="app-list-cards">
        <SwipeDeleteRow
          v-for="song in visibleSongs"
          :key="song.id"
          :disabled="!workspace.canEditSongs && !workspace.canEditSetlists"
          :end-enabled="workspace.canEditSongs"
          :start-enabled="workspace.canEditSetlists"
          :held="swipeHoldId === song.id"
          @end="confirmDeleteSong(song)"
          @start="openAddToSetlist(song)"
        >
          <AppListRow
            :to="`/songs/${song.id}`"
            :title="song.title"
            :subtitle="song.artist || undefined"
            :meta="songMeta(song)"
          />
        </SwipeDeleteRow>
      </div>
      <div
        v-if="songsHasMore"
        ref="songsRevealSentinel"
        class="app-reveal-sentinel"
        aria-hidden="true"
      />
    </template>

    <AddToSetlistSheet ref="addToSetlist" @closed="swipeHoldId = null" />

    <SongFiltersSheet
      v-model:open="filtersOpen"
      v-model:filters="filters"
      :extra-themes="facets.themes"
      :extra-meters="facets.timeSignatures"
    />
  </div>
</template>

<style scoped>
.songs-toolbar {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

:deep(.app-header__trailing) {
  gap: var(--app-space-3);
}

.songs-filter-action {
  position: relative;
  transform-origin: center;
}

.songs-filter-action :deep(.app-icon) {
  width: 1.15rem !important;
  height: 1.15rem !important;
}

.songs-filter-action--on {
  background: color-mix(in srgb, var(--app-accent-text) 16%, transparent);
}

.songs-filter-action__count {
  position: absolute;
  top: -0.2rem;
  right: -0.2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.05rem;
  height: 1.05rem;
  padding: 0 0.25rem;
  border-radius: var(--app-control-radius);
  background: var(--app-accent-text);
  color: var(--app-accent-contrast);
  font-size: 0.65rem;
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.songs-active__chip {
  --chip-tone: var(--app-accent-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-height: 2rem;
  padding: 0 0.75rem;
  border: 1px solid transparent;
  border-radius: var(--app-control-radius);
  background: color-mix(in srgb, var(--chip-tone) 16%, transparent);
  color: var(--chip-tone);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  cursor: pointer;
  flex-shrink: 0;
}

.songs-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
  font-size: var(--app-text-xs);
  font-weight: 650;
  color: var(--app-muted);
}

.songs-reset {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 700;
  cursor: pointer;
}

.songs-active {
  margin-inline: calc(-1 * var(--app-page-inline));
  padding-inline: var(--app-page-inline);
}

:global(html.app-dark) .songs-active__chip {
  background: color-mix(in srgb, var(--chip-tone) 20%, transparent);
}

@media (min-width: 768px) {
  .songs-active {
    margin-inline: calc(-1 * var(--app-space-6));
    padding-inline: var(--app-space-6);
  }
}
</style>
