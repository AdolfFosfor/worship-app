<script setup lang="ts">
import {
  SONG_ACTIVITIES,
  SONG_METERS,
  SONG_TEMPOS,
  SONG_THEMES,
  SONG_TYPES,
  emptySongLibraryFilters,
  libraryFiltersActive,
  normalizeTimeSignature,
  type SongLibraryFilters,
} from '~~/shared/songs/library'
import { formatKeyDisplay, keysEqualPitch } from '~/utils/music/keys'

const open = defineModel<boolean>('open', { default: false })
const filters = defineModel<SongLibraryFilters>('filters', { required: true })

const props = defineProps<{
  extraThemes: string[]
  extraMeters: string[]
}>()

const { t } = useAppLocale()
const groups = useSongFilterGroups()
const keyDraft = ref('C')

const hasFilters = computed(() => libraryFiltersActive(filters.value))

const keyDraftSelected = computed(() =>
  filters.value.keys.some((key) => keysEqualPitch(key, keyDraft.value)),
)

function withExtras(base: readonly string[], extras: Iterable<string>): string[] {
  const rest = [...new Set(extras)].filter((item) => !base.includes(item))
  return [...base, ...rest.sort((a, b) => a.localeCompare(b))]
}

const choices = computed<Record<keyof SongLibraryFilters, readonly string[]>>(() => ({
  types: SONG_TYPES,
  themes: withExtras(SONG_THEMES, [...props.extraThemes, ...filters.value.themes]),
  tempos: SONG_TEMPOS,
  keys: [],
  timeSignatures: withExtras(
    SONG_METERS,
    [...props.extraMeters, ...filters.value.timeSignatures]
      .map(normalizeTimeSignature)
      .filter((meter): meter is string => Boolean(meter)),
  ),
  activity: SONG_ACTIVITIES,
}))

function selected(field: keyof SongLibraryFilters): string[] {
  return filters.value[field]
}

function setField(field: keyof SongLibraryFilters, values: string[]) {
  filters.value = { ...filters.value, [field]: values }
}

function toggle(field: keyof SongLibraryFilters, value: string) {
  const list = selected(field)
  setField(field, list.includes(value) ? list.filter((item) => item !== value) : [...list, value])
}

function toggleKey(key: string) {
  const rest = filters.value.keys.filter((item) => !keysEqualPitch(item, key))
  setField('keys', rest.length < filters.value.keys.length ? rest : [...rest, key])
}

function reset() {
  filters.value = emptySongLibraryFilters()
  keyDraft.value = 'C'
}
</script>

<template>
  <AppTopSheet v-model:open="open" expanded :aria-label="t('songs.filtersTitle')">
    <button
      v-if="hasFilters"
      type="button"
      class="song-filters-sheet__reset"
      @click="reset"
    >
      {{ t('songs.reset') }}
    </button>

    <section v-for="group in groups" :key="group.field" class="song-filters-sheet__section">
      <h3>{{ t(group.titleKey) }}</h3>
      <template v-if="group.field === 'keys'">
        <div v-if="filters.keys.length" class="song-filters-sheet__chips song-filters-sheet__chips--keys">
          <button
            v-for="key in filters.keys"
            :key="key"
            type="button"
            class="song-filters-sheet__chip song-filters-sheet__chip--on"
            data-haptic="tick"
            :aria-label="t('common.remove')"
            @click="toggleKey(key)"
          >
            {{ formatKeyDisplay(key) }}
          </button>
        </div>
        <SongKeyPicker v-model="keyDraft" />
        <button
          type="button"
          class="song-filters-sheet__key-add"
          @click="toggleKey(keyDraft)"
        >
          {{ keyDraftSelected ? t('common.remove') : t('common.add') }}
        </button>
      </template>
      <div v-else class="song-filters-sheet__chips">
        <button
          v-for="value in choices[group.field]"
          :key="value"
          type="button"
          class="song-filters-sheet__chip"
          :class="[
            `app-tone--${group.kind}`,
            { 'song-filters-sheet__chip--on': selected(group.field).includes(value) },
          ]"
          :aria-pressed="selected(group.field).includes(value)"
          @click="toggle(group.field, value)"
        >
          {{ group.label(value) }}
        </button>
      </div>
    </section>
  </AppTopSheet>
</template>

<style scoped>
.song-filters-sheet__reset {
  align-self: flex-end;
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 700;
  cursor: pointer;
}

.song-filters-sheet__section h3 {
  margin: 0 0 0.45rem;
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.song-filters-sheet__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.song-filters-sheet__chips--keys {
  margin-bottom: 0.55rem;
}

.song-filters-sheet__key-add {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2.5rem;
  margin-top: 0.55rem;
  padding: 0 0.75rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-bg);
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 700;
  cursor: pointer;
}

.song-filters-sheet__chip {
  min-height: 2rem;
  padding: 0 0.75rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-control-radius);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  cursor: pointer;
}

.song-filters-sheet__chip--on {
  border-color: transparent;
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

.song-filters-sheet__chip--on:is(.app-tone--type, .app-tone--theme, .app-tone--tempo, .app-tone--meter) {
  background: color-mix(in srgb, var(--chip-tone) 16%, transparent);
  color: var(--chip-tone);
}

:global(html.app-dark) .song-filters-sheet__chip--on:is(.app-tone--type, .app-tone--theme, .app-tone--tempo, .app-tone--meter) {
  background: color-mix(in srgb, var(--chip-tone) 20%, transparent);
}
</style>
