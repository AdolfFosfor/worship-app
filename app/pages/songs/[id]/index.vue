<script setup lang="ts">
import type { Setlist, SetlistWithItems, Song } from '~~/shared/types'
import type { StagePlaylistInfo } from '~/components/chart/ChordStageView.vue'
import { icons } from '~/utils/icons'
import { capoToMatchSounding } from '~/utils/music/capo'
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
import { songThemeMessageKey, songTypeMessageKey } from '~~/shared/songs/library'
import { songToInput } from '~/utils/mappers'
import { safeInternalPath } from '~/utils/safeInternalPath'

const route = useRoute()
const auth = useAuthStore()
const workspace = useWorkspaceStore()
const { t, sessionTitle, locale } = useAppLocale()
const { getSong, peekSong, updateSong } = useSongs()
const { songById } = useSongCache()
const { syncSongsOnActivate } = useSongsRevision()
const { listUpcomingSetlistsForSong, addSongToSetlist, getSetlist } = useSetlists()
const { rememberSetlist, peekSetlist } = useSetlistCache()
const toast = useToast()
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
const pickerVisible = ref(false)
const pickerLoading = ref(false)
const pickerBusy = ref(false)
const createSetlistOpen = ref(false)
const createSetlistSheet = ref<{ open: () => void } | null>(null)
const upcomingSetlists = ref<Setlist[]>([])
const alreadyInSetlists = ref<Setlist[]>([])

function openCreateSetlistFromPicker() {
  pickerVisible.value = false
  // После закрытия Dialog — в том же жесте клика держим soft KB через proxy.
  createSetlistSheet.value?.open()
}

/** Тональность на экране просмотра — ± мутирует схему. */
const viewKey = ref('C')
/** Держим FS между песнями сет-листа (навигация remount'ит страницу). */
const stageFullscreen = useState('chord-stage-fullscreen', () => false)

const {
  styleVars: lyricsStageStyleVars,
  syncFromStorage: syncLyricsStageSize,
} = useStageChordSize('lyrics')
const lyricsPageActive = ref(true)

const showSongManage = computed(() => workspace.canEditSongs)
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
  const frets = capoToMatchSounding(viewKey.value, originalSounding.value)
  return frets > 0 ? frets : 0
})

const libraryTempo = computed(() => {
  if (!song.value?.bpm) return null
  return `${song.value.bpm} ${t('song.bpmUnit')}`
})

const libraryMeter = computed(() => song.value?.timeSignature || null)

const libraryTypes = computed(() =>
  (song.value?.types ?? []).map((type) => {
    const key = songTypeMessageKey(type)
    return key ? t(key) : type
  }),
)

const libraryThemes = computed(() =>
  (song.value?.themes ?? []).map((theme) => {
    const key = songThemeMessageKey(theme)
    return key ? t(key) : theme
  }),
)

const libraryTagsVisible = computed(
  () => libraryTypes.value.length > 0 || libraryThemes.value.length > 0,
)

const libraryFactsVisible = computed(
  () => Boolean(libraryTempo.value || libraryMeter.value),
)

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
const hasChartView = computed(() => Boolean(displayChart.value || displayChords.value))

const viewMode = ref<SongViewMode>(readSongViewMode())

const plainSheet = computed(() => (plainMode.value ? (song.value?.chordSheet ?? '') : ''))
const displayPlainSheet = computed(() =>
  transposePlainSheet(plainSheet.value, semitones.value, viewKey.value),
)

const showLyricsFullscreen = computed(
  () =>
    Boolean(stageFullscreen.value) &&
    lyricsPageActive.value &&
    (plainMode.value ? Boolean(plainSheet.value.trim()) : viewMode.value === 'lyrics'),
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
  if (mode === 'lyrics') syncLyricsStageSize()
  if (!hasChartView.value || !hasLyricsView.value) return
  writeSongViewMode(mode)
})

function setViewMode(mode: SongViewMode) {
  viewMode.value = resolveSongViewMode(mode, hasChartView.value, hasLyricsView.value)
}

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

const setlistContext = useState<SetlistWithItems | null>('chord-stage-setlist', () => null)

watch(
  setlistContextId,
  async (sid) => {
    if (!sid) {
      if (setlistContext.value) setlistContext.value = null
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

async function navigateSetlistNeighbor(dir: 'prev' | 'next') {
  if (setlistNavBusy) return
  const neighbor = setlistNeighbor(dir)
  if (!neighbor) return
  setlistNavBusy = true
  useHaptics().selection()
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

function goSetlistNeighbor(dir: 'prev' | 'next') {
  if (!setlistNeighbor(dir)) return
  void navigateSetlistNeighbor(dir)
}

/** Листание сет-листа свайпом — как в fullscreen stage */
const playlistSwipeEnabled = computed(
  () => Boolean(setlistNav.value) && !stageFullscreen.value,
)

const {
  onTouchStart: onPlaylistTouchStart,
  onTouchMove: onPlaylistTouchMove,
  onTouchEnd: onPlaylistTouchEnd,
  onWheel: onPlaylistWheel,
  resetGesture: resetPlaylistSwipe,
} = usePlaylistSwipeNav({
  enabled: playlistSwipeEnabled,
  onPrev: () => goSetlistNeighbor('prev'),
  onNext: () => goSetlistNeighbor('next'),
  // edge-back гасится через [data-playlist-swipe-nav]
  ignoreEdgeReserve: true,
})

const lyricsFsSwipeEnabled = computed(
  () =>
    Boolean(showLyricsFullscreen.value) &&
    Boolean(stagePlaylist.value && stagePlaylist.value.total > 1),
)

const {
  onTouchStart: onLyricsFsTouchStart,
  onTouchMove: onLyricsFsTouchMove,
  onTouchEnd: onLyricsFsTouchEnd,
  onWheel: onLyricsFsWheel,
  resetGesture: resetLyricsFsSwipe,
} = usePlaylistSwipeNav({
  enabled: lyricsFsSwipeEnabled,
  onPrev: () => goSetlistNeighbor('prev'),
  onNext: () => goSetlistNeighbor('next'),
  ignoreEdgeReserve: true,
})

watch(stageFullscreen, () => {
  resetPlaylistSwipe()
  resetLyricsFsSwipe()
})

function keyViewUserId() {
  return auth.user?.id ?? null
}

function persistKeyView() {
  if (!song.value) return
  writeKeyViewPrefs(
    keyViewPrefsId(song.value.id, plainMode.value),
    { key: viewKey.value },
    keyViewUserId(),
  )
}

function onViewKeyChange(next: string) {
  viewKey.value = next
  persistKeyView()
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
    saved: readKeyViewPrefs(keyViewPrefsId(next.id, plainMode.value), keyViewUserId()),
  })
}

if (song.value) syncViewFromSong(song.value)

watch(plainMode, () => {
  if (song.value) syncViewFromSong(song.value)
})

const TITLE_MAX_LEN = 48
const titleFocused = ref(false)
const titleEl = ref<HTMLElement | null>(null)
const titleBusy = ref(false)
const canEditTitle = computed(() => workspace.canEditSongs)

async function syncTitleEl(raw?: string | null) {
  await nextTick()
  if (!titleEl.value || titleFocused.value) return
  const value = raw ?? song.value?.title
  if (value == null) return
  if (titleEl.value.textContent !== value) {
    titleEl.value.textContent = value
  }
}

watch(
  () => song.value?.title,
  (next) => {
    void syncTitleEl(next)
  },
)

watch(titleEl, () => {
  void syncTitleEl()
})

function readTitleText() {
  return (titleEl.value?.innerText ?? '').replace(/\s+/g, ' ').trim()
}

function placeTitleCaretAtEnd() {
  const el = titleEl.value
  if (!el) return
  const range = document.createRange()
  range.selectNodeContents(el)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

function onTitlePointerDown(event: PointerEvent) {
  event.preventDefault()
  const el = titleEl.value
  if (!el || !song.value) return
  if (!titleFocused.value) {
    titleFocused.value = true
    haptics.tap()
  }
  el.focus({ preventScroll: true })
  placeTitleCaretAtEnd()
}

function onTitleFocus() {
  if (!song.value) return
  titleFocused.value = true
  placeTitleCaretAtEnd()
}

function onTitleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    titleEl.value?.blur()
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    if (song.value && titleEl.value) {
      titleEl.value.textContent = song.value.title
    }
    titleEl.value?.blur()
  }
}

function onTitleBeforeInput(event: Event) {
  const e = event as InputEvent
  if (!e.inputType.startsWith('insert')) return
  const el = titleEl.value
  if (!el) return
  const sel = window.getSelection()
  const selected = sel?.toString().length ?? 0
  const len = (el.innerText || '').length - selected
  const incoming = e.data?.length ?? 1
  if (len + incoming > TITLE_MAX_LEN) {
    e.preventDefault()
  }
}

function onTitlePaste(event: ClipboardEvent) {
  event.preventDefault()
  const el = titleEl.value
  if (!el) return
  const paste = event.clipboardData?.getData('text/plain') ?? ''
  const sel = window.getSelection()
  const selected = sel?.toString().length ?? 0
  const current = el.innerText || ''
  const room = TITLE_MAX_LEN - (current.length - selected)
  if (room <= 0) return
  document.execCommand('insertText', false, paste.slice(0, room))
}

function patchCachedSongTitle(songId: string, title: string) {
  const stage = setlistContext.value
  if (stage) {
    const next = {
      ...stage,
      items: stage.items.map((item) =>
        item.songId === songId ? { ...item, song: { ...item.song, title } } : item,
      ),
    }
    setlistContext.value = next
    rememberSetlist(next)
  }
  const cachedSl = peekSetlist(setlistContextId.value ?? '')
  if (cachedSl && cachedSl.id !== stage?.id) {
    rememberSetlist({
      ...cachedSl,
      items: cachedSl.items.map((item) =>
        item.songId === songId ? { ...item, song: { ...item.song, title } } : item,
      ),
    })
  }
}

async function commitTitle() {
  titleFocused.value = false
  if (!song.value || titleBusy.value) return
  const next = readTitleText().slice(0, TITLE_MAX_LEN)
  if (!next) {
    if (titleEl.value) titleEl.value.textContent = song.value.title
    return
  }
  if (titleEl.value) titleEl.value.textContent = next
  if (next === song.value.title) return

  titleBusy.value = true
  const prev = song.value.title
  song.value = { ...song.value, title: next }
  patchCachedSongTitle(song.value.id, next)
  try {
    await updateSong(song.value.id, {
      ...songToInput(song.value),
      title: next,
    })
  } catch (e) {
    song.value = { ...song.value, title: prev }
    patchCachedSongTitle(song.value.id, prev)
    if (titleEl.value) titleEl.value.textContent = prev
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.saveFailed'),
      life: 4000,
    })
  } finally {
    titleBusy.value = false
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

function closePersonalNote() {
  personalNoteOpen.value = false
}

async function confirmPersonalNote() {
  try {
    if (personalNoteTarget.value.kind === 'section') {
      await saveSectionNote(personalNoteTarget.value.sectionId, personalNoteDraft.value)
    } else {
      await saveTrackNote(personalNoteDraft.value)
    }
    personalNoteOpen.value = false
    toast.add({ severity: 'success', summary: t('common.saved'), life: 1800 })
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.saveFailed'),
      life: 4000,
    })
  }
}

function onPersonalNoteAfterEnter() {
  personalNoteInput.value?.focus()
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
    if (!song.value) error.value = e instanceof Error ? e.message : t('songs.notFound')
  } finally {
    loading.value = false
  }
}

const { markSongsSynced } = syncSongsOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))
onMounted(() => {
  void load()
})

/** KeepAlive: подтянуть свежий кэш после edit (key/capo/chart), не только при смене id. */
function applyCachedSong() {
  const cached = peekSong(id.value)
  if (!cached) return false
  if (cached === song.value) return true
  song.value = cached
  syncViewFromSong(cached)
  return true
}

onActivated(() => {
  lyricsPageActive.value = true
  syncLyricsStageSize()
  applyCachedSong()
  if (song.value?.id !== id.value) {
    void load({ quiet: true })
    return
  }
  // Ревизия уже бампнута updateSong — quiet force подтянет БД, peek уже показал новое
  void load({ quiet: true })
})

onDeactivated(() => {
  lyricsPageActive.value = false
})

watch(
  () => songById.value[id.value],
  (cached) => {
    if (!cached || cached === song.value) return
    song.value = cached
    syncViewFromSong(cached)
  },
)

function setlistToastDetail(serviceDate: string) {
  try {
    const tag = ({ ru: 'ru-RU', ro: 'ro-RO', en: 'en-GB' })[locale.value] ?? 'en-GB'
    return new Intl.DateTimeFormat(tag, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(`${serviceDate}T12:00:00`))
  } catch {
    return serviceDate
  }
}

async function openSetlistPicker() {
  if (!song.value) return
  pickerLoading.value = true
  try {
    const listed = await listUpcomingSetlistsForSong(song.value.id)
    upcomingSetlists.value = listed.available
    alreadyInSetlists.value = listed.alreadyIn
    pickerVisible.value = true
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('setlists.loadFailed'),
      life: 4000,
    })
  } finally {
    pickerLoading.value = false
  }
}

async function addToSetlist(setlist: Setlist) {
  if (!song.value || pickerBusy.value) return
  pickerBusy.value = true
  const title = sessionTitle(setlist.title)
  try {
    const overrideKey = viewKey.value !== songKey.value ? viewKey.value : null
    await addSongToSetlist(setlist.id, song.value.id, overrideKey)
    pickerVisible.value = false
    toast.add({
      severity: 'success',
      summary: t('setlist.added', { title }),
      detail: setlistToastDetail(setlist.serviceDate),
      life: 2500,
    })
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.addFailed'),
      life: 4000,
    })
  } finally {
    pickerBusy.value = false
  }
}

async function onSetlistCreatedFromPicker(setlist: Setlist) {
  if (!song.value) return
  try {
    const overrideKey = viewKey.value !== songKey.value ? viewKey.value : null
    await addSongToSetlist(setlist.id, song.value.id, overrideKey)
    toast.add({
      severity: 'success',
      summary: t('setlist.added', { title: sessionTitle(setlist.title) }),
      detail: setlistToastDetail(setlist.serviceDate),
      life: 2500,
    })
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.addFailed'),
      life: 4000,
    })
  }
}

const { revealEditable } = useHeaderEditableTitle({
  title: () => song.value?.title ?? '',
  canEdit: canEditTitle,
  entityKey: () => song.value?.id ?? id.value,
})
</script>

<template>
  <div
    class="app-page"
    :class="{
      'song-view--playlist-swipe': Boolean(setlistNav),
    }"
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
      <AppHeaderPortal
        :active="revealEditable"
        to="[data-app-header-title]"
      >
        <h1
          v-show="revealEditable"
          ref="titleEl"
          class="app-header-editable-title app-header-editable-title--editable"
          :class="{ 'is-editing': titleFocused }"
          contenteditable="true"
          spellcheck="false"
          :aria-label="t('song.editTitleAria')"
          @pointerdown="onTitlePointerDown"
          @focus="onTitleFocus"
          @blur="commitTitle"
          @keydown="onTitleKeydown"
          @beforeinput="onTitleBeforeInput"
          @paste="onTitlePaste"
        />
      </AppHeaderPortal>
      <AppHeaderTrailing>
        <button
          v-if="showAddToSetlist"
          key="add-to-setlist"
          type="button"
          class="app-header-action"
          :aria-label="t('songs.ariaAddToSetlist')"
          @click="openSetlistPicker"
        >
          <AppIcon :name="icons.listPlus" />
        </button>
        <NuxtLink
          v-if="showSongManage"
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
            :aria-label="t('stage.nextSong')"
            @click="goSetlistNeighbor('next')"
          >
            <span class="song-view__setlist-peer">{{ setlistNav.nextTitle }}</span>
            <AppIcon :name="icons.arrowRight" size="1.05rem" />
          </button>
        </div>
      </nav>

      <div v-if="libraryTagsVisible" class="song-view__tags app-chip-row">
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
        <div class="song-view__row song-view__row--head">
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
        class="song-view__modes"
        :model-value="viewMode"
        :options="viewModeOptions"
        :aria-label="t('song.viewModeAria')"
        @update:model-value="setViewMode"
      />

      <AppSection v-if="plainMode && plainSheet.trim()">
        <div v-if="libraryFactsVisible" class="app-fact-row song-view__library-facts" role="group">
          <span v-if="libraryTempo" class="app-fact app-fact--bpm">{{ libraryTempo }}</span>
          <span v-if="libraryMeter" class="app-fact app-fact--meter">{{ libraryMeter }}</span>
        </div>
        <div class="song-lyrics-stage" :style="lyricsStageStyleVars">
          <div class="song-lyrics-stage__toolbar">
            <StageSizeControls class="song-lyrics-stage__sizes" />
            <div class="song-lyrics-stage__mid" aria-hidden="true" />
            <button
              type="button"
              class="song-lyrics-stage__fs app-ring-hover"
              :aria-label="t('stage.ariaFullscreen')"
              @click="stageFullscreen = true"
            >
              <AppIcon :name="icons.fullscreen" size="1.15rem" />
            </button>
          </div>
          <PlainChordSheet :text="displayPlainSheet" />
        </div>
      </AppSection>
      <AppSection v-else-if="plainMode && viewModeEmptyKey">
        <p class="song-view__mode-empty">{{ t(viewModeEmptyKey) }}</p>
      </AppSection>
      <AppSection v-else-if="viewMode === 'chart' && displayChart">
        <ChordStageView
          :chart="displayChart"
          :title="song.title"
          :tempo="libraryTempo"
          :meter="libraryMeter"
          :playlist="stagePlaylist"
          :fullscreen="stageFullscreen"
          :section-notes="personalSectionNotes"
          :notes-editable="notesEditable"
          :song-key="viewKey"
          @update:fullscreen="stageFullscreen = $event"
          @prev="goSetlistNeighbor('prev')"
          @next="goSetlistNeighbor('next')"
          @edit-section-note="openSectionNote"
        />
      </AppSection>
      <AppSection v-else-if="viewMode === 'chart' && displayChords">
        <div v-if="libraryFactsVisible" class="app-fact-row song-view__library-facts" role="group">
          <span v-if="libraryTempo" class="app-fact app-fact--bpm">{{ libraryTempo }}</span>
          <span v-if="libraryMeter" class="app-fact app-fact--meter">{{ libraryMeter }}</span>
        </div>
        <ChordSheet :text="displayChords" />
      </AppSection>

      <AppSection v-else-if="viewMode === 'lyrics' && lyricsDoc?.blocks.length">
        <div
          class="song-lyrics-stage"
          :style="lyricsStageStyleVars"
        >
          <div class="song-lyrics-stage__toolbar">
            <StageSizeControls class="song-lyrics-stage__sizes" />
            <div class="song-lyrics-stage__mid" aria-hidden="true" />
            <button
              type="button"
              class="song-lyrics-stage__fs app-ring-hover"
              :aria-label="t('stage.ariaFullscreen')"
              @click="stageFullscreen = true"
            >
              <AppIcon :name="icons.fullscreen" size="1.15rem" />
            </button>
          </div>
          <LyricChordView
            :doc="lyricsDoc"
            :chart="displayChart ?? song.chordChart"
            :show-chords="false"
            :editable="false"
          />
        </div>
      </AppSection>
      <AppSection v-else-if="viewMode === 'lyrics' && song.lyrics">
        <div
          class="song-lyrics-stage"
          :style="lyricsStageStyleVars"
        >
          <div class="song-lyrics-stage__toolbar">
            <StageSizeControls class="song-lyrics-stage__sizes" />
            <div class="song-lyrics-stage__mid" aria-hidden="true" />
            <button
              type="button"
              class="song-lyrics-stage__fs app-ring-hover"
              :aria-label="t('stage.ariaFullscreen')"
              @click="stageFullscreen = true"
            >
              <AppIcon :name="icons.fullscreen" size="1.15rem" />
            </button>
          </div>
          <ChordSheet :text="song.lyrics" />
        </div>
      </AppSection>
      <AppSection v-else-if="viewModeEmptyKey">
        <p class="song-view__mode-empty">{{ t(viewModeEmptyKey) }}</p>
      </AppSection>

      <Teleport to=".app-shell">
        <div
          v-if="showLyricsFullscreen && song"
          class="song-lyrics-stage song-lyrics-stage--fullscreen"
          :style="lyricsStageStyleVars"
          role="dialog"
          data-no-edge-swipe
          :aria-label="t('stage.ariaFullscreenDialog')"
          @touchstart.passive="onLyricsFsTouchStart"
          @touchmove="onLyricsFsTouchMove"
          @touchend="onLyricsFsTouchEnd"
          @touchcancel="onLyricsFsTouchEnd"
          @wheel="onLyricsFsWheel"
        >
          <div class="song-lyrics-stage__toolbar">
            <StageSizeControls class="song-lyrics-stage__sizes" />
            <div class="song-lyrics-stage__mid" aria-hidden="true" />
            <button
              type="button"
              class="song-lyrics-stage__fs app-ring-hover"
              :aria-label="t('stage.ariaExitFullscreen')"
              @click="stageFullscreen = false"
            >
              <AppIcon :name="icons.fullscreenExit" size="1.15rem" />
            </button>
          </div>

          <div
            v-if="song.title || stagePlaylist"
            class="song-lyrics-stage__titlebar"
            :class="{ 'song-lyrics-stage__titlebar--solo': !stagePlaylist || stagePlaylist.total <= 1 }"
          >
            <button
              v-if="stagePlaylist && stagePlaylist.total > 1 && stagePlaylist.canPrev"
              type="button"
              class="song-lyrics-stage__nav app-ring-hover"
              :aria-label="t('stage.prevSong')"
              @click.stop="goSetlistNeighbor('prev')"
            >
              <AppIcon :name="icons.arrowLeft" size="1.15rem" />
            </button>
            <span
              v-else-if="stagePlaylist && stagePlaylist.total > 1"
              class="song-lyrics-stage__nav-spacer"
              aria-hidden="true"
            />

            <div class="song-lyrics-stage__title-block">
              <h2 class="song-lyrics-stage__song-title">{{ song.title }}</h2>
              <p v-if="stagePlaylist" class="song-lyrics-stage__song-pos">
                {{ t('stage.setlistPos', { index: stagePlaylist.index, total: stagePlaylist.total }) }}
              </p>
            </div>

            <button
              v-if="stagePlaylist && stagePlaylist.total > 1 && stagePlaylist.canNext"
              type="button"
              class="song-lyrics-stage__nav app-ring-hover"
              :aria-label="t('stage.nextSong')"
              @click.stop="goSetlistNeighbor('next')"
            >
              <AppIcon :name="icons.arrowRight" size="1.15rem" />
            </button>
            <span
              v-else-if="stagePlaylist && stagePlaylist.total > 1"
              class="song-lyrics-stage__nav-spacer"
              aria-hidden="true"
            />
          </div>

          <div class="song-lyrics-stage__body">
            <PlainChordSheet v-if="plainMode" :text="displayPlainSheet" />
            <LyricChordView
              v-else-if="lyricsDoc?.blocks.length"
              :doc="lyricsDoc"
              :chart="displayChart ?? song.chordChart"
              :show-chords="false"
              :editable="false"
            />
            <ChordSheet v-else-if="song.lyrics" :text="song.lyrics" />
          </div>
        </div>
      </Teleport>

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
        @dismiss="closePersonalNote"
        @confirm="confirmPersonalNote"
        @after-enter="onPersonalNoteAfterEnter"
      >
        <p class="song-view__note-hint">{{ t('song.personalNoteHint') }}</p>
        <textarea
          ref="personalNoteInput"
          v-model="personalNoteDraft"
          class="app-top-sheet__field app-top-sheet__field--area"
          rows="6"
          maxlength="2000"
          :placeholder="
            personalNoteTarget.kind === 'section'
              ? t('song.personalNoteSectionPlaceholder')
              : t('song.personalNotePlaceholder')
          "
          enterkeyhint="enter"
          @keydown.meta.enter.prevent="confirmPersonalNote"
          @keydown.ctrl.enter.prevent="confirmPersonalNote"
        />
      </AppTopSheet>

      <AddToSetlistSheet
        v-model:open="pickerVisible"
        :setlists="upcomingSetlists"
        :already-in="alreadyInSetlists"
        :loading="pickerLoading"
        :busy="pickerBusy"
        @select="addToSetlist"
        @create="openCreateSetlistFromPicker"
      />

      <CreateSetlistSheet
        ref="createSetlistSheet"
        v-model:open="createSetlistOpen"
        :navigate-on-create="false"
        @created="onSetlistCreatedFromPicker"
      />
    </template>
  </div>
</template>

<style scoped>
.song-view__modes {
  /* Тянем тулбар схемы/текста ближе к сегменту */
  margin: 0 0 calc(var(--app-space-2) - 16px);
}

.song-lyrics-stage {
  --stage-content: 1;
  --stage-chrome: 1;

  display: flex;
  flex-direction: column;
  gap: max(0.45rem, calc(var(--app-space-2) * var(--stage-chrome)));
}

.song-lyrics-stage--fullscreen {
  position: absolute;
  inset: 0;
  z-index: 80;
  width: 100%;
  max-width: 100%;
  padding-top: calc(var(--app-safe-top) + var(--app-space-3));
  padding-right: var(--app-safe-right);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  background: var(--app-bg);
  overflow: auto;
  box-sizing: border-box;
  overscroll-behavior-y: contain;
  touch-action: pan-y;
}

.song-lyrics-stage__toolbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--app-space-2);
  margin-bottom: var(--app-space-2);
}

.song-lyrics-stage--fullscreen .song-lyrics-stage__toolbar {
  padding: 0 var(--app-page-inline);
}

.song-lyrics-stage__sizes {
  justify-self: start;
  width: fit-content;
  max-width: 100%;
}

.song-lyrics-stage__mid {
  justify-self: center;
  min-width: 0;
}

.song-lyrics-stage__fs,
.song-lyrics-stage__nav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  cursor: pointer;
}

.song-lyrics-stage__fs {
  justify-self: end;
  flex-shrink: 0;
}

.song-lyrics-stage__nav-spacer {
  width: 2.5rem;
  height: 2.5rem;
}

.song-lyrics-stage__titlebar {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) 2.5rem;
  align-items: center;
  gap: var(--app-space-1);
  padding: 0 var(--app-page-inline);
}

.song-lyrics-stage__titlebar--solo {
  grid-template-columns: minmax(0, 1fr);
}

.song-lyrics-stage__title-block {
  min-width: 0;
  text-align: center;
}

.song-lyrics-stage__song-title {
  margin: 0;
  font-size: var(--app-text-md);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.song-lyrics-stage__song-pos {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-2xs);
  font-weight: 650;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.song-lyrics-stage__body {
  padding: 0 var(--app-page-inline) var(--app-space-4);
}

.song-lyrics-stage :deep(.lyric-chord) {
  gap: max(0.5rem, calc(0.75rem * var(--stage-chrome)));
}

.song-lyrics-stage :deep(.lyric-chord__block) {
  padding:
    max(0.45rem, calc(0.65rem * var(--stage-chrome)))
    max(0.55rem, calc(0.75rem * var(--stage-chrome)))
    max(0.5rem, calc(0.75rem * var(--stage-chrome)));
}

.song-lyrics-stage :deep(.lyric-chord__head) {
  margin-bottom: max(0.3rem, calc(0.45rem * var(--stage-chrome)));
}

.song-lyrics-stage :deep(.lyric-chord__label) {
  font-size: calc(0.75rem * var(--stage-chrome));
}

.song-lyrics-stage :deep(.lyric-chord__line) {
  margin: max(0.14rem, calc(0.25rem * var(--stage-chrome))) 0;
  min-height: calc(1.6rem * var(--stage-content));
}

.song-lyrics-stage :deep(.lyric-chord__line--chords) {
  padding-top: calc(1.15rem * var(--stage-content));
}

.song-lyrics-stage :deep(.lyric-chord__text),
.song-lyrics-stage :deep(.chord-sheet) {
  font-size: calc(1rem * var(--stage-content));
  line-height: calc(1.45 * (0.92 + 0.08 * var(--stage-content)));
}

.song-lyrics-stage :deep(.lyric-chord__anchor),
.song-lyrics-stage :deep(.lyric-chord__drop) {
  /* Аккорды над текстом — ближе к content, но слабее текста */
  font-size: calc(0.78rem * ((var(--stage-content) + var(--stage-chrome)) / 2));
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
  flex-direction: column;
  gap: var(--app-space-1);
}

.song-view__row--head {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
}

.song-view__row--controls {
  flex-direction: row;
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
