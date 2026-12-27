<script setup lang="ts">
import { errorMessage } from '~/utils/errors'
import type { SetlistWithItems, Song } from '~~/shared/types'
import type { StagePlaylistInfo } from '~/components/chart/StageShell.vue'
import { icons } from '~/utils/icons'
import {
  readKeyViewPrefs,
  resolveSongViewKey,
  writeKeyViewPrefs,
} from '~/utils/music/keyViewPrefs'
import { normalizeLegacyChordsText, transposeChart } from '~/utils/music/chart'
import { formatKeyDisplay, keyDistance, keysEqualPitch } from '~/utils/music/keys'
import { transposeText } from '~/utils/music/transpose'
import {
  parsePlainLyrics,
  readSongViewMode,
  resolveSongViewMode,
  writeSongViewMode,
  type SongViewMode,
} from '~/utils/music/lyrics'
import { transposePlainSheet } from '~/utils/music/plainChordSheet'
import {
  keyViewPrefsId,
  setlistItemDisplayKey,
  songDisplayKey,
  songDisplaySoundingKey,
} from '~/utils/music/displayMode'
import { songToInput } from '~/utils/mappers'
import { safeInternalPath } from '~/utils/safeInternalPath'

const route = useRoute()
const auth = useAuthStore()
const workspace = useWorkspaceStore()
const { t, songTypeLabel, songThemeLabel } = useAppLocale()
const { getSong, updateSong } = useSongs()
const { songById, peekSong } = useSongCache()
const { syncOnActivate: syncSongsOnActivate } = useSongsRevision()
const { getSetlist } = useSetlists()
const { rememberSetlist, peekSetlist } = useSetlistCache()
const { showError, showSuccess } = useAppToast()
const haptics = useHaptics()

const id = computed(() => String(route.params.id))
const {
  trackBody: personalTrackNote,
  sectionNotes: personalSectionNotes,
  saving: personalNoteSaving,
  fetchNote: fetchPersonalNote,
  saveTrackNote,
  saveSectionNote,
} = useSongMemberNote(id)

type PersonalNoteTarget =
  | { kind: 'track' }
  | { kind: 'section'; sectionId: string; label: string }

const personalNoteOpen = ref(false)
const personalNoteTarget = ref<PersonalNoteTarget>({ kind: 'track' })
const personalNoteDraft = ref('')
const personalNoteInput = ref<HTMLTextAreaElement | null>(null)
const song = ref<Song | null>(peekSong(id.value))
const loading = ref(!song.value)
const error = ref<string | null>(null)
const addToSetlist = ref<{ open: (songId: string) => Promise<void> } | null>(null)

/** Тональность на экране просмотра — ± мутирует схему. */
const viewKey = ref('C')
/** Держим FS между песнями сет-листа (навигация remount'ит страницу). */
const stageFullscreen = useStageFullscreen()

const showPersonalNote = computed(() => Boolean(workspace.membership?.id))
const { viewOnly } = useOfflineMode()
const notesEditable = computed(() => showPersonalNote.value && !viewOnly.value)

const personalNoteSheetTitle = computed(() => {
  if (personalNoteTarget.value.kind === 'section') {
    return t('song.personalNoteSectionTitle', { section: personalNoteTarget.value.label })
  }
  return t('song.personalNoteTrackTitle')
})

const plainMode = computed(() => workspace.baktishtStyle)
const songKey = computed(() => (song.value ? songDisplayKey(song.value, plainMode.value) : 'C'))

const originalSounding = computed(() =>
  song.value ? songDisplaySoundingKey(song.value, plainMode.value) : '',
)

/**
 * При сдвиге степпера: капо, с которым текущие формы звучат как оригинал.
 * 0 — тональность не меняли или капо не нужен.
 */
const viewCapoForOriginal = computed(() => {
  if (!song.value) return 0
  if (keysEqualPitch(viewKey.value, songKey.value)) return 0
  return keyDistance(viewKey.value, originalSounding.value)
})

const libraryTempo = computed(() => {
  if (!song.value?.bpm) return null
  return `${song.value.bpm} ${t('song.bpmUnit')}`
})

const libraryMeter = computed(() => song.value?.timeSignature || null)

const libraryTypes = computed(() => (song.value?.types ?? []).map(songTypeLabel))
const libraryThemes = computed(() => (song.value?.themes ?? []).map(songThemeLabel))

const semitones = computed(() => {
  if (!song.value) return 0
  return keyDistance(songKey.value, viewKey.value)
})

const displayChords = computed(() =>
  transposeText(normalizeLegacyChordsText(song.value?.chords), semitones.value),
)

const displayChart = computed(() => {
  const chart = song.value?.chordChart
  if (!chart) return null
  return transposeChart(chart, semitones.value)
})

const lyricsDoc = computed(() => {
  if (!song.value) return null
  return (
    song.value.lyricsDoc ??
    parsePlainLyrics(song.value.lyrics ?? '', song.value.chordChart, null)
  )
})

const hasLyricsView = computed(() => Boolean(lyricsDoc.value?.blocks.length || song.value?.lyrics))
const hasChartView = computed(() => Boolean(song.value?.chordChart || displayChords.value))

const viewMode = ref<SongViewMode>(readSongViewMode())

const plainSheet = computed(() => (plainMode.value ? (song.value?.chordSheet ?? '') : ''))
const displayPlainSheet = computed(() =>
  transposePlainSheet(plainSheet.value, semitones.value, viewKey.value),
)

const viewModeOptions = computed(() => [
  { value: 'chart' as const, label: t('song.viewChart') },
  { value: 'lyrics' as const, label: t('song.viewLyrics') },
])

const showViewModes = computed(
  () => !plainMode.value && hasChartView.value && hasLyricsView.value,
)

const viewModeEmptyKey = computed(() => {
  if (plainMode.value) return plainSheet.value.trim() ? null : 'song.viewEmptyLyrics'
  if (viewMode.value === 'chart' && !hasChartView.value) return 'song.viewEmptyChart'
  if (viewMode.value === 'lyrics' && !hasLyricsView.value) return 'song.viewEmptyLyrics'
  return null
})

watch(
  [() => song.value?.id, hasChartView, hasLyricsView],
  () => {
    viewMode.value = resolveSongViewMode(
      readSongViewMode(),
      hasChartView.value,
      hasLyricsView.value,
    )
  },
  { immediate: true },
)

watch(viewMode, (mode) => {
  if (!hasChartView.value || !hasLyricsView.value) return
  writeSongViewMode(mode)
})

/** Если открыли песню из сет-листа — листаем соседние в фуллскрине. */
const fromPath = computed(() => safeInternalPath(route.query.from, ''))
const setlistContextId = computed(() => {
  const match = fromPath.value.match(/^\/setlists\/([^/?#]+)$/)
  return match?.[1] ?? null
})

/** Из сет-листа «В сет» не рисуем — песня уже внутри сета. */
const showAddToSetlist = computed(
  () => workspace.canEditSetlists && !setlistContextId.value,
)

const setlistContext = useStageSetlist()

watch(
  setlistContextId,
  async (sid) => {
    if (!sid) {
      setlistContext.value = null
      return
    }
    if (setlistContext.value?.id === sid) return
    try {
      setlistContext.value = await getSetlist(sid)
    } catch {
      setlistContext.value = null
    }
  },
  { immediate: true },
)

watch(
  () => route.path,
  (path) => {
    if (!path.startsWith('/songs/')) stageFullscreen.value = false
  },
)

const setlistIndex = computed(() => {
  const sl = setlistContext.value
  if (!sl?.items.length || !setlistContextId.value) return -1
  return sl.items.findIndex((item) => item.songId === id.value)
})

const stagePlaylist = computed<StagePlaylistInfo | null>(() => {
  const idx = setlistIndex.value
  const sl = setlistContext.value
  if (idx < 0 || !sl) return null
  return {
    index: idx + 1,
    total: sl.items.length,
    canPrev: idx > 0,
    canNext: idx < sl.items.length - 1,
  }
})

const setlistNav = computed(() => {
  const idx = setlistIndex.value
  const sl = setlistContext.value
  if (idx < 0 || !sl || sl.items.length < 2) return null
  const prev = sl.items[idx - 1]
  const next = sl.items[idx + 1]
  return {
    index: idx + 1,
    total: sl.items.length,
    canPrev: Boolean(prev),
    canNext: Boolean(next),
    prevTitle: prev?.song.title ?? '',
    nextTitle: next?.song.title ?? '',
  }
})

function setlistNeighbor(dir: 'prev' | 'next') {
  const sl = setlistContext.value
  if (!sl) return null
  const idx = setlistIndex.value
  if (idx < 0) return null
  const item = sl.items[dir === 'prev' ? idx - 1 : idx + 1]
  if (!item) return null
  return {
    songId: item.songId,
    key: setlistItemDisplayKey(item, plainMode.value),
    hasChart: plainMode.value
      ? Boolean(item.song.chordSheet?.trim())
      : Boolean(item.song.chordChart),
  }
}

let setlistNavBusy = false

async function goSetlistNeighbor(dir: 'prev' | 'next') {
  if (setlistNavBusy) return
  const neighbor = setlistNeighbor(dir)
  if (!neighbor) return
  setlistNavBusy = true
  haptics.tick()
  if (!neighbor.hasChart) stageFullscreen.value = false
  try {
    // replace: иначе Back в TMA ходит по цепочке песен вместо сет-листа
    await navigateTo(
      {
        path: `/songs/${neighbor.songId}`,
        query: {
          key: neighbor.key,
          from: fromPath.value,
        },
      },
      { replace: true },
    )
  } finally {
    setlistNavBusy = false
  }
}

/** Листание сет-листа свайпом — как в fullscreen stage */
const {
  onTouchStart: onPlaylistTouchStart,
  onTouchMove: onPlaylistTouchMove,
  onTouchEnd: onPlaylistTouchEnd,
  onWheel: onPlaylistWheel,
  resetGesture: resetPlaylistSwipe,
} = usePlaylistSwipeNav({
  enabled: () => Boolean(setlistNav.value) && !stageFullscreen.value,
  onPrev: () => void goSetlistNeighbor('prev'),
  onNext: () => void goSetlistNeighbor('next'),
})

watch(stageFullscreen, resetPlaylistSwipe)

function onViewKeyChange(next: string) {
  viewKey.value = next
  if (song.value) {
    writeKeyViewPrefs(keyViewPrefsId(song.value.id, plainMode.value), next, auth.user?.id)
  }
}

/** `?key=` относится к режиму, в котором открыли страницу. */
const queryKeyPlain = ref(plainMode.value)
watch(
  () => route.query.key,
  () => {
    queryKeyPlain.value = plainMode.value
  },
  { flush: 'sync' },
)

function syncViewFromSong(next: Song) {
  const keyFromQuery =
    typeof route.query.key === 'string' && queryKeyPlain.value === plainMode.value
      ? route.query.key
      : null
  viewKey.value = resolveSongViewKey({
    songKey: songDisplayKey(next, plainMode.value),
    queryKey: keyFromQuery,
    saved: readKeyViewPrefs(keyViewPrefsId(next.id, plainMode.value), auth.user?.id),
  })
}

if (song.value) syncViewFromSong(song.value)

watch(plainMode, () => {
  if (song.value) syncViewFromSong(song.value)
})

function patchCachedSongTitle(songId: string, title: string) {
  const patch = (setlist: SetlistWithItems): SetlistWithItems => ({
    ...setlist,
    items: setlist.items.map((item) =>
      item.songId === songId ? { ...item, song: { ...item.song, title } } : item,
    ),
  })
  const stage = setlistContext.value
  if (stage) {
    setlistContext.value = patch(stage)
    rememberSetlist(setlistContext.value)
  }
  const cached = setlistContextId.value ? peekSetlist(setlistContextId.value) : null
  if (cached && cached.id !== stage?.id) rememberSetlist(patch(cached))
}

async function saveTitle(next: string) {
  const current = song.value
  if (!current) return
  song.value = { ...current, title: next }
  patchCachedSongTitle(current.id, next)
  try {
    await updateSong(current.id, songToInput(song.value))
  } catch (e) {
    song.value = { ...song.value, title: current.title }
    patchCachedSongTitle(current.id, current.title)
    throw e
  }
}

function openTrackNote() {
  if (!notesEditable.value) return
  personalNoteTarget.value = { kind: 'track' }
  personalNoteDraft.value = personalTrackNote.value
  personalNoteOpen.value = true
}

function openSectionNote(payload: { sectionId: string; label: string }) {
  if (!notesEditable.value) return
  personalNoteTarget.value = { kind: 'section', ...payload }
  personalNoteDraft.value = personalSectionNotes.value[payload.sectionId] ?? ''
  personalNoteOpen.value = true
}

const desktopPointer = useMediaQuery('(hover: hover) and (pointer: fine)')

watch([personalNoteInput, personalNoteDraft], ([el]) => {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`
}, { flush: 'post' })

function onPersonalNoteEnter(event: KeyboardEvent) {
  if (event.isComposing || event.shiftKey) return
  if (!desktopPointer.value && !event.metaKey && !event.ctrlKey) return
  event.preventDefault()
  if (!personalNoteSaving.value) void confirmPersonalNote()
}

async function confirmPersonalNote() {
  try {
    if (personalNoteTarget.value.kind === 'section') {
      await saveSectionNote(personalNoteTarget.value.sectionId, personalNoteDraft.value)
    } else {
      await saveTrackNote(personalNoteDraft.value)
    }
    personalNoteOpen.value = false
    showSuccess(t('common.saved'), { life: 1800 })
  } catch (e) {
    showError(e, 'common.saveFailed')
  }
}

async function load(opts?: { quiet?: boolean }) {
  await ensureOfflineCache()
  const cached = peekSong(id.value)
  if (cached) {
    song.value = cached
    syncViewFromSong(cached)
    loading.value = false
  } else if (!opts?.quiet) {
    loading.value = true
  }
  error.value = null
  try {
    // С кэша — сразу; force при quiet/ревизии или если кэша не было
    song.value = await getSong(id.value, {
      force: Boolean(opts?.quiet) || !cached,
    })
    syncViewFromSong(song.value)
    markSongsSynced()
    if (showPersonalNote.value) void fetchPersonalNote().catch(() => undefined)
  } catch (e) {
    if (!song.value) error.value = errorMessage(e, t('songs.notFound'))
  } finally {
    loading.value = false
  }
}

const markSongsSynced = syncSongsOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))
onMounted(() => {
  void load()
})

/** KeepAlive: подтянуть свежий кэш после edit (key/capo/chart), затем БД. */
onActivated(() => {
  const cached = peekSong(id.value)
  if (cached && cached !== song.value) {
    song.value = cached
    syncViewFromSong(cached)
  }
  void load({ quiet: true })
})

watch(
  () => songById.value[id.value],
  (cached) => {
    if (!cached || cached === song.value) return
    song.value = cached
    syncViewFromSong(cached)
  },
)

const { revealEditable } = useHeaderEditableTitle({
  title: () => song.value?.title ?? '',
  canEdit: () => workspace.canEditSongs,
  entityKey: () => song.value?.id ?? id.value,
})
</script>

<template>
  <div
    class="app-page"
    :class="{ 'song-view--playlist-swipe': setlistNav }"
    :data-playlist-swipe-nav="setlistNav ? '' : undefined"
    @touchstart.passive="onPlaylistTouchStart"
    @touchmove="onPlaylistTouchMove"
    @touchend="onPlaylistTouchEnd"
    @touchcancel="onPlaylistTouchEnd"
    @wheel="onPlaylistWheel"
  >
    <AppLoading v-if="loading" />
    <AppError v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="song">
      <AppEditableHeaderTitle
        :value="song.title"
        :active="revealEditable"
        :label="t('song.editTitleAria')"
        :save="saveTitle"
      />
      <AppHeaderTrailing>
        <button
          v-if="showAddToSetlist"
          key="add-to-setlist"
          type="button"
          class="app-header-action"
          :aria-label="t('songs.ariaAddToSetlist')"
          @click="addToSetlist?.open(song.id)"
        >
          <AppIcon :name="icons.listPlus" />
        </button>
        <NuxtLink
          v-if="workspace.canEditSongs"
          key="edit-song"
          :to="{
            path: `/songs/${song.id}/edit`,
            query: {
              ...(fromPath ? { from: fromPath } : {}),
              ...(typeof route.query.key === 'string' ? { key: route.query.key } : {}),
            },
          }"
          class="app-header-action"
          :aria-label="t('common.edit')"
        >
          <AppIcon :name="icons.edit" />
        </NuxtLink>
      </AppHeaderTrailing>

      <nav
        v-if="setlistNav"
        class="song-view__setlist-nav"
        :aria-label="t('stage.setlistPos', { index: setlistNav.index, total: setlistNav.total })"
      >
        <div class="song-view__setlist-side song-view__setlist-side--prev">
          <button
            v-if="setlistNav.canPrev"
            type="button"
            class="song-view__setlist-btn app-ring-hover"
            data-haptic="off"
            :aria-label="t('stage.prevSong')"
            @click="goSetlistNeighbor('prev')"
          >
            <AppIcon :name="icons.arrowLeft" size="1.05rem" />
            <span class="song-view__setlist-peer">{{ setlistNav.prevTitle }}</span>
          </button>
        </div>
        <span class="song-view__setlist-pos" aria-hidden="true">
          {{ setlistNav.index }}/{{ setlistNav.total }}
        </span>
        <div class="song-view__setlist-side song-view__setlist-side--next">
          <button
            v-if="setlistNav.canNext"
            type="button"
            class="song-view__setlist-btn song-view__setlist-btn--next app-ring-hover"
            data-haptic="off"
            :aria-label="t('stage.nextSong')"
            @click="goSetlistNeighbor('next')"
          >
            <span class="song-view__setlist-peer">{{ setlistNav.nextTitle }}</span>
            <AppIcon :name="icons.arrowRight" size="1.05rem" />
          </button>
        </div>
      </nav>

      <div v-if="libraryTypes.length || libraryThemes.length" class="song-view__tags app-chip-row">
        <span
          v-for="(tag, index) in libraryTypes"
          :key="`type-${tag}-${index}`"
          class="app-pill app-pill--type"
        >{{ tag }}</span>
        <span
          v-for="(tag, index) in libraryThemes"
          :key="`theme-${tag}-${index}`"
          class="app-pill app-pill--theme"
        >{{ tag }}</span>
      </div>

      <section class="song-view__panel app-panel">
        <div class="song-view__row">
          <div class="song-view__copy">
            <p v-if="song.artist" class="song-view__artist">{{ song.artist }}</p>
            <div class="song-view__original-row">
              <p class="song-view__original">{{ formatKeyDisplay(originalSounding) }}</p>
              <span
                v-if="viewCapoForOriginal"
                class="song-view__capo-badge"
              >{{ t('song.capoFret', { n: viewCapoForOriginal }) }}</span>
            </div>
          </div>
          <KeyStepper
            :model-value="viewKey"
            :original="songKey"
            class="song-view__key-stepper"
            @update:model-value="onViewKeyChange"
          />
        </div>

        <PersonalNoteCue
          v-if="showPersonalNote"
          class="song-view__track-note"
          :text="personalTrackNote || null"
          :empty-label="t('song.personalNoteTrackEmpty')"
          :interactive="notesEditable"
          @edit="openTrackNote"
        />
      </section>

      <AppSegmentedControl
        v-if="showViewModes"
        v-model="viewMode"
        class="song-view__modes"
        :options="viewModeOptions"
        :aria-label="t('song.viewModeAria')"
      />

      <AppSection v-if="plainMode && plainSheet.trim()">
        <SongFacts class="song-view__library-facts" :tempo="libraryTempo" :meter="libraryMeter" />
        <StageShell
          v-model:fullscreen="stageFullscreen"
          mode="lyrics"
          :title="song.title"
          :playlist="stagePlaylist"
          @prev="goSetlistNeighbor('prev')"
          @next="goSetlistNeighbor('next')"
        >
          <PlainChordSheet :text="displayPlainSheet" />
        </StageShell>
      </AppSection>
      <AppSection v-else-if="plainMode && viewModeEmptyKey">
        <p class="song-view__mode-empty">{{ t(viewModeEmptyKey) }}</p>
      </AppSection>
      <AppSection v-else-if="viewMode === 'chart' && displayChart">
        <ChordStageView
          v-model:fullscreen="stageFullscreen"
          :chart="displayChart"
          :title="song.title"
          :tempo="libraryTempo"
          :meter="libraryMeter"
          :playlist="stagePlaylist"
          :section-notes="personalSectionNotes"
          :notes-editable="notesEditable"
          :song-key="viewKey"
          @prev="goSetlistNeighbor('prev')"
          @next="goSetlistNeighbor('next')"
          @edit-section-note="openSectionNote"
        />
      </AppSection>
      <AppSection v-else-if="viewMode === 'chart' && displayChords">
        <SongFacts class="song-view__library-facts" :tempo="libraryTempo" :meter="libraryMeter" />
        <ChordSheet :text="displayChords" />
      </AppSection>

      <AppSection v-else-if="viewMode === 'lyrics' && hasLyricsView">
        <StageShell
          v-model:fullscreen="stageFullscreen"
          mode="lyrics"
          :title="song.title"
          :playlist="stagePlaylist"
          @prev="goSetlistNeighbor('prev')"
          @next="goSetlistNeighbor('next')"
        >
          <LyricsView v-if="lyricsDoc?.blocks.length" :doc="lyricsDoc" />
          <ChordSheet v-else :text="song.lyrics ?? ''" />
        </StageShell>
      </AppSection>
      <AppSection v-else-if="viewModeEmptyKey">
        <p class="song-view__mode-empty">{{ t(viewModeEmptyKey) }}</p>
      </AppSection>

      <a
        v-if="song.youtubeUrl"
        class="song-view__yt"
        :href="song.youtubeUrl"
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="song-view__yt-mark" aria-hidden="true">
          <svg class="song-view__yt-logo" viewBox="0 0 24 24" fill="currentColor">
            <path
              d="M23.5 6.2a3.05 3.05 0 0 0-2.14-2.16C19.4 3.5 12 3.5 12 3.5s-7.4 0-9.36.54A3.05 3.05 0 0 0 .5 6.2 32.1 32.1 0 0 0 0 12a32.1 32.1 0 0 0 .5 5.8 3.05 3.05 0 0 0 2.14 2.16C4.6 20.5 12 20.5 12 20.5s7.4 0 9.36-.54a3.05 3.05 0 0 0 2.14-2.16A32.1 32.1 0 0 0 24 12a32.1 32.1 0 0 0-.5-5.8ZM9.75 15.5v-7L16 12l-6.25 3.5Z"
            />
          </svg>
        </span>
        <span class="song-view__yt-copy">
          <span class="song-view__yt-title">{{ t('song.extraYoutube') }}</span>
          <span class="song-view__yt-sub">{{ t('songs.openVideo') }}</span>
        </span>
        <AppIcon :name="icons.chevronRight" class="song-view__yt-chevron" size="1.05rem" />
      </a>

      <AppTopSheet
        v-model:open="personalNoteOpen"
        :aria-label="personalNoteSheetTitle"
        :confirm-label="t('common.save')"
        :confirm-disabled="personalNoteSaving"
        @confirm="confirmPersonalNote"
        @after-enter="personalNoteInput?.focus()"
      >
        <p class="song-view__note-hint">{{ t('song.personalNoteHint') }}</p>
        <textarea
          ref="personalNoteInput"
          v-model="personalNoteDraft"
          class="app-top-sheet__field song-view__note-input"
          rows="2"
          maxlength="2000"
          :placeholder="
            personalNoteTarget.kind === 'section'
              ? t('song.personalNoteSectionPlaceholder')
              : t('song.personalNotePlaceholder')
          "
          enterkeyhint="enter"
          @keydown.enter="onPersonalNoteEnter"
        />
      </AppTopSheet>

      <AddToSetlistSheet ref="addToSetlist" :override-key="viewKey !== songKey ? viewKey : null" />
    </template>
  </div>
</template>

<style scoped>
.song-view__modes {
  /* Тянем тулбар схемы/текста ближе к сегменту */
  margin: 0 0 calc(var(--app-space-2) - 16px);
}

/* pan-y: вертикальный скролл страницы; горизонталь — листание сет-листа */
.song-view--playlist-swipe {
  touch-action: pan-y;
}

.song-view__mode-empty {
  margin: 0;
  padding: var(--app-space-3) 0;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
  line-height: 1.4;
  text-align: center;
}

.song-view__setlist-nav {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: var(--app-space-2);
  margin: -0.55rem 0 -0.25rem;
  padding: 0;
}

.song-view__setlist-side {
  display: flex;
  min-width: 0;
}

.song-view__setlist-side--prev {
  justify-content: flex-start;
}

.song-view__setlist-side--next {
  justify-content: flex-end;
}

.song-view__setlist-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  width: fit-content;
  max-width: 100%;
  min-height: 2rem;
  margin: 0;
  padding: 0.2rem 0.5rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  line-height: 1.2;
  text-align: left;
  cursor: pointer;
  transition:
    background-color var(--app-duration) var(--app-ease),
    opacity var(--app-duration) var(--app-ease),
    outline-color var(--app-duration) var(--app-ease);
}

.song-view__setlist-btn--next {
  text-align: right;
}

.song-view__setlist-peer {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-view__setlist-pos {
  justify-self: center;
  font-size: var(--app-text-2xs);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--app-muted);
}

.song-view__panel {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  padding: 0.7rem var(--app-page-inline);
}

.song-view__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
}

.song-view__copy {
  min-width: 0;
}

.song-view__artist {
  margin: 0 0 0.35rem;
  font-size: var(--app-text-sm);
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--app-muted);
}

.song-view__original-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.45rem;
  min-width: 0;
}

.song-view__original {
  margin: 0;
  font-size: var(--app-text-2xl);
  font-weight: 700;
  letter-spacing: -0.03em;
  color: var(--app-ink);
  line-height: 1;
}

.song-view__capo-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.45rem;
  padding: 0.12rem 0.5rem;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--app-accent) 12%, var(--app-bg));
  color: var(--app-accent-text);
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.2;
  white-space: nowrap;
  transform: translateY(0.1rem);
}

.song-view__library-facts {
  margin: 0 0 var(--app-space-2);
}

.song-view__tags {
  margin-block-start: calc(var(--app-space-1) - var(--app-space-5));
  margin-inline: calc(-1 * var(--app-page-inline));
  padding-inline: var(--app-page-inline);
}

.song-view__key-stepper {
  flex-shrink: 0;
  align-self: center;
}

.song-view__track-note {
  margin-top: 0;
}

.song-view__note-input {
  flex-shrink: 0;
  max-height: 12rem;
  resize: none;
  overflow-y: auto;
}

.song-view__note-hint {
  margin: 0 0 var(--app-space-2);
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
  line-height: 1.35;
}

.song-view__yt {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  width: 100%;
  min-height: 3.5rem;
  padding: var(--app-space-3) var(--app-page-inline);
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-ink);
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color var(--app-duration) var(--app-ease),
    transform var(--app-duration) var(--app-ease);
}

.song-view__yt:active {
  background: var(--app-press);
  transform: scale(0.99);
}

.song-view__yt-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  flex-shrink: 0;
  border-radius: var(--app-radius-sm);
  background: #ff0033;
  color: #fff;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, #000 8%, transparent);
}

.song-view__yt-logo {
  display: block;
  width: 1.35rem;
  height: 1.35rem;
}

.song-view__yt-copy {
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
  flex: 1;
}

.song-view__yt-title {
  font-size: var(--app-text-md);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
}

.song-view__yt-sub {
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
  line-height: 1.3;
}

.song-view__yt-chevron {
  flex-shrink: 0;
  color: var(--app-muted);
  opacity: 0.55;
}
</style>
