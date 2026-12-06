<script setup lang="ts">
import type { Setlist, SetlistWithItems, Song, SongLyricsDoc } from '~~/shared/types'
import type { StagePlaylistInfo } from '~/components/chart/ChordStageView.vue'
import { icons } from '~/utils/icons'
import { capoToMatchSounding, soundingKey } from '~/utils/music/capo'
import { readKeyViewPrefs, writeKeyViewPrefs } from '~/utils/music/keyViewPrefs'
import {
  chartFromProgressionAndLyrics,
  isPlainProgression,
  isValidTimeSignature,
  normalizeLegacyChordsText,
  transposeChart,
} from '~/utils/music/chart'
import { formatKeyDisplay, keyDistance, keysEqualPitch } from '~/utils/music/keys'
import { transposeText } from '~/utils/music/transpose'
import {
  autoPlaceAllBlocks,
  parsePlainLyrics,
  readSongViewMode,
  resolveSongViewMode,
  serializeLyricsDoc,
  writeSongViewMode,
  type SongViewMode,
} from '~/utils/music/lyrics'
import {
  importPdfChordSheet,
  type ChordSheetImportMode,
} from '~/utils/music/import'
import { localTodayKey } from '~/utils/dates'
import { songThemeMessageKey, songTypeMessageKey } from '~~/shared/songs/library'
import { songToInput } from '~/utils/mappers'
import { safeInternalPath } from '~/utils/safeInternalPath'

const route = useRoute()
const workspace = useWorkspaceStore()
const { t, sessionTitle, locale } = useAppLocale()

const dateLocaleTag = computed(
  () => ({ ru: 'ru-RU', ro: 'ro-RO', en: 'en-GB' })[locale.value] ?? 'en-GB',
)
const { getSong, peekSong, updateSong } = useSongs()
const { songById } = useSongCache()
const { syncSongsOnActivate } = useSongsRevision()
const { fetchSetlists, songInSetlist, addSongToSetlist, getSetlist } = useSetlists()
const { rememberSetlist, peekSetlist } = useSetlistCache()
const toast = useToast()
const haptics = useHaptics()
const { requireConfirm } = useAppConfirm()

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

const personalNoteSheetTitle = computed(() => {
  if (personalNoteTarget.value.kind === 'section') {
    return t('song.personalNoteSectionTitle', { section: personalNoteTarget.value.label })
  }
  return t('song.personalNoteTrackTitle')
})

const originalSounding = computed(() =>
  song.value ? soundingKey(song.value.key, song.value.capo) : '',
)

/**
 * При сдвиге степпера: капо, с которым текущие формы звучат как оригинал.
 * 0 — тональность не меняли или капо не нужен.
 */
const viewCapoForOriginal = computed(() => {
  if (!song.value) return 0
  if (keysEqualPitch(viewKey.value, song.value.key)) return 0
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
  return keyDistance(song.value.key, viewKey.value)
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

const showLyricsFullscreen = computed(
  () =>
    Boolean(stageFullscreen.value) &&
    lyricsPageActive.value &&
    (viewMode.value === 'lyrics' || viewMode.value === 'lyricsChords'),
)

const placementDraft = ref<SongLyricsDoc | null>(null)
const placementBaseline = ref<string | null>(null)
const placementEditing = ref(false)
const placementBusy = ref(false)
/** Пока открыт confirm сброса — не открываем второй и не пускаем route leave дважды. */
let placementDiscardPending = false

const importSheetOpen = ref(false)
const importMode = ref<ChordSheetImportMode>('lyricsAndChords')
const importFile = ref<File | null>(null)
const importBusy = ref(false)
const importFileInput = ref<HTMLInputElement | null>(null)

const importModeOptions = computed(() => [
  { value: 'chordsOnly' as const, label: t('lyrics.importChordsOnly') },
  { value: 'lyricsAndChords' as const, label: t('lyrics.importLyricsAndChords') },
])

const importConfirmEnabled = computed(
  () => Boolean(importFile.value) && !importBusy.value,
)

/** Конец имени (…pro.pdf) всегда виден; начало сжимается с ellipsis. */
const importFileNameParts = computed(() => {
  const name = importFile.value?.name?.trim()
  if (!name) return null
  const keepEnd = 22
  if (name.length <= keepEnd + 8) return { head: name, tail: '' }
  return {
    head: name.slice(0, -keepEnd),
    tail: name.slice(-keepEnd),
  }
})

const activeLyricsDoc = computed(() => placementDraft.value ?? lyricsDoc.value)

const viewModeOptions = computed(() => {
  const options: Array<{
    value: SongViewMode
    label: string
    tone?: 'warn'
  }> = [
    { value: 'chart', label: t('song.viewChart') },
    { value: 'lyrics', label: t('song.viewLyrics') },
  ]
  if (import.meta.dev) {
    options.push({
      value: 'lyricsChords',
      label: t('song.viewLyricsChordsBeta'),
      tone: 'warn',
    })
  }
  return options
})

const isPlacementDirty = computed(() => {
  if (!placementEditing.value || !placementDraft.value || placementBaseline.value == null) {
    return false
  }
  return JSON.stringify(placementDraft.value) !== placementBaseline.value
})

const showViewModes = computed(() => hasChartView.value && hasLyricsView.value)

const hasChartContent = computed(() => Boolean(displayChart.value || displayChords.value))
const hasLyricsContent = computed(() =>
  Boolean(activeLyricsDoc.value?.blocks.length || song.value?.lyrics),
)

const viewModeEmptyKey = computed(() => {
  if (viewMode.value === 'chart' && !hasChartContent.value) return 'song.viewEmptyChart'
  if (
    (viewMode.value === 'lyrics' || viewMode.value === 'lyricsChords') &&
    !hasLyricsContent.value
  ) {
    return 'song.viewEmptyLyrics'
  }
  return null
})

function discardPlacement() {
  placementEditing.value = false
  placementDraft.value = null
  placementBaseline.value = null
  importSheetOpen.value = false
}

function markPlacementBaseline(doc: SongLyricsDoc) {
  placementBaseline.value = JSON.stringify(doc)
}

function beginPlacement(doc: SongLyricsDoc) {
  const clone = JSON.parse(JSON.stringify(doc)) as SongLyricsDoc
  placementDraft.value = clone
  markPlacementBaseline(clone)
  placementEditing.value = true
  applyViewMode('lyricsChords')
}

function applyViewMode(mode: SongViewMode) {
  viewMode.value = resolveSongViewMode(mode, hasChartView.value, hasLyricsView.value)
}

function requestDiscardPlacement(onProceed: () => void) {
  if (!isPlacementDirty.value) {
    discardPlacement()
    onProceed()
    return
  }
  if (placementDiscardPending) return
  placementDiscardPending = true
  requireConfirm({
    title: t('lyrics.discardPlacementTitle'),
    message: t('lyrics.discardPlacementMessage'),
    acceptLabel: t('lyrics.discardPlacementAccept'),
    accept: () => {
      placementDiscardPending = false
      discardPlacement()
      onProceed()
    },
    reject: () => {
      placementDiscardPending = false
    },
  })
}

watch(
  () => song.value?.id,
  (nextId, prevId) => {
    if (nextId === prevId) return
    discardPlacement()
    viewMode.value = resolveSongViewMode(
      readSongViewMode(),
      hasChartView.value,
      hasLyricsView.value,
    )
  },
)

watch(
  [hasChartView, hasLyricsView],
  () => {
    const preferred = placementEditing.value ? 'lyricsChords' : readSongViewMode()
    viewMode.value = resolveSongViewMode(
      preferred,
      hasChartView.value,
      hasLyricsView.value,
    )
  },
  { immediate: true },
)

watch(viewMode, (mode) => {
  if (mode === 'lyrics' || mode === 'lyricsChords') syncLyricsStageSize()
  if (!hasChartView.value || !hasLyricsView.value) return
  writeSongViewMode(mode)
})

function setViewMode(mode: SongViewMode) {
  const next = resolveSongViewMode(mode, hasChartView.value, hasLyricsView.value)
  if (next === viewMode.value) return
  const leavingPlacement = placementEditing.value && next !== 'lyricsChords'
  if (leavingPlacement) {
    requestDiscardPlacement(() => {
      applyViewMode(next)
    })
    return
  }
  applyViewMode(next)
}

onBeforeRouteLeave(() => {
  if (!isPlacementDirty.value) {
    if (placementEditing.value) discardPlacement()
    return true
  }
  if (placementDiscardPending) return false
  return new Promise<boolean>((resolve) => {
    placementDiscardPending = true
    requireConfirm({
      title: t('lyrics.discardPlacementTitle'),
      message: t('lyrics.discardPlacementMessage'),
      acceptLabel: t('lyrics.discardPlacementAccept'),
      accept: () => {
        placementDiscardPending = false
        discardPlacement()
        resolve(true)
      },
      reject: () => {
        placementDiscardPending = false
        resolve(false)
      },
    })
  })
})

const canBuildFromProgression = computed(() => {
  const s = song.value
  if (!s || s.chordChart) return false
  if (!isPlainProgression(s.chords)) return false
  return Boolean(lyricsDoc.value?.blocks.length)
})

async function buildChartFromProgression(enterPlacement = false) {
  if (!song.value || !lyricsDoc.value || !canBuildFromProgression.value) return
  placementBusy.value = true
  try {
    const ts = isValidTimeSignature(song.value.timeSignature)
      ? song.value.timeSignature
      : '4/4'
    const chart = chartFromProgressionAndLyrics(song.value.chords, lyricsDoc.value, ts)
    const placed = autoPlaceAllBlocks(
      JSON.parse(JSON.stringify(lyricsDoc.value)) as SongLyricsDoc,
      chart,
      { progression: true },
    )
    const input = songToInput(song.value)
    input.chordChart = chart
    input.lyricsDoc = placed
    input.lyrics = serializeLyricsDoc(placed)
    song.value = await updateSong(song.value.id, input)
    toast.add({ severity: 'success', summary: t('lyrics.progressionBuilt'), life: 2200 })
    if (enterPlacement) {
      beginPlacement(placed)
    } else {
      applyViewMode('lyricsChords')
    }
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.saveFailed'),
      life: 4000,
    })
  } finally {
    placementBusy.value = false
  }
}

async function startPlacementEdit() {
  if (!showSongManage.value) return
  try {
    // Force fresh lyrics_doc — cache may still hold a pre-split long line
    song.value = await getSong(id.value, { force: true })
  } catch {
    /* keep current song */
  }
  if (!lyricsDoc.value) return
  if (canBuildFromProgression.value) {
    await buildChartFromProgression(true)
    return
  }
  beginPlacement(lyricsDoc.value)
}

function cancelPlacementEdit() {
  requestDiscardPlacement(() => {})
}

function onPlacementDocUpdate(doc: SongLyricsDoc) {
  placementDraft.value = doc
}

function autoPlaceAll() {
  if (!placementDraft.value || !song.value?.chordChart) return
  placementDraft.value = autoPlaceAllBlocks(placementDraft.value, song.value.chordChart)
}

async function savePlacement() {
  if (!song.value || !placementDraft.value) return
  placementBusy.value = true
  try {
    const input = songToInput(song.value)
    input.lyricsDoc = placementDraft.value
    input.lyrics = serializeLyricsDoc(placementDraft.value)
    song.value = await updateSong(song.value.id, input)
    discardPlacement()
    toast.add({ severity: 'success', summary: t('common.saved'), life: 2000 })
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('common.saveFailed'),
      life: 4000,
    })
  } finally {
    placementBusy.value = false
  }
}

function openImportSheet() {
  importMode.value = 'lyricsAndChords'
  importFile.value = null
  if (importFileInput.value) importFileInput.value.value = ''
  importSheetOpen.value = true
}

function closeImportSheet() {
  if (importBusy.value) return
  importSheetOpen.value = false
  importFile.value = null
  if (importFileInput.value) importFileInput.value.value = ''
}

function onImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  if (file && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: t('lyrics.importFailed'),
      life: 4000,
    })
    input.value = ''
    importFile.value = null
    return
  }
  importFile.value = file
}

function pickImportFile() {
  importFileInput.value?.click()
}

function importErrorDetail(error: unknown): string {
  const code = error instanceof Error ? error.message : ''
  if (code === 'PDF_EMPTY') return t('lyrics.importEmpty')
  if (code === 'PDF_NO_CHORDS') return t('lyrics.importNoChords')
  if (code === 'PDF_NO_LYRICS') return t('lyrics.importNoLyrics')
  return error instanceof Error ? error.message : t('lyrics.importFailed')
}

async function confirmImportPdf() {
  if (!song.value || !importFile.value || importBusy.value) return
  importBusy.value = true
  try {
    const result = await importPdfChordSheet(
      importFile.value,
      importMode.value,
      placementDraft.value ?? lyricsDoc.value,
    )
    const input = songToInput(song.value)
    input.chordChart = result.chart
    if (result.lyricsDoc) {
      input.lyricsDoc = result.lyricsDoc
      input.lyrics = result.lyricsPlain
    }
    song.value = await updateSong(song.value.id, input)
    if (result.lyricsDoc) {
      const next = JSON.parse(JSON.stringify(result.lyricsDoc)) as SongLyricsDoc
      placementDraft.value = next
      markPlacementBaseline(next)
      placementEditing.value = true
    } else if (placementDraft.value && song.value.chordChart) {
      // Chart сохранён, lyricsDoc на сервере нет — auto-place остаётся dirty до Save.
      placementDraft.value = autoPlaceAllBlocks(placementDraft.value, song.value.chordChart)
    }
    importSheetOpen.value = false
    importFile.value = null
    if (importFileInput.value) importFileInput.value.value = ''
    toast.add({ severity: 'success', summary: t('lyrics.importSuccess'), life: 2000 })
    haptics.success()
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: importErrorDetail(e),
      life: 4000,
    })
  } finally {
    importBusy.value = false
  }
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
    key: item.key ?? item.song.key,
    hasChart: Boolean(item.song.chordChart),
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
  if (!isPlacementDirty.value) {
    if (placementEditing.value) discardPlacement()
    void navigateSetlistNeighbor(dir)
    return
  }
  requestDiscardPlacement(() => {
    void navigateSetlistNeighbor(dir)
  })
}

function persistKeyView() {
  if (!song.value) return
  writeKeyViewPrefs(song.value.id, { key: viewKey.value })
}

function syncViewFromSong(next: Song) {
  const keyFromQuery = typeof route.query.key === 'string' ? route.query.key : null
  const saved = readKeyViewPrefs(next.id)
  if (keyFromQuery) {
    viewKey.value = keyFromQuery
  } else if (saved) {
    viewKey.value = saved.key
  } else {
    viewKey.value = next.key
  }
}

if (song.value) syncViewFromSong(song.value)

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

watch(viewKey, () => {
  if (!song.value) return
  persistKeyView()
})

function formatSetlistDate(iso: string) {
  try {
    return new Intl.DateTimeFormat(dateLocaleTag.value, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(iso + 'T12:00:00'))
  } catch {
    return iso
  }
}

function openTrackNote() {
  personalNoteTarget.value = { kind: 'track' }
  personalNoteDraft.value = personalTrackNote.value
  personalNoteOpen.value = true
}

function openSectionNote(payload: { sectionId: string; label: string }) {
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

async function openSetlistPicker() {
  pickerLoading.value = true
  try {
    const today = localTodayKey()
    const all = await fetchSetlists()
    upcomingSetlists.value = all
      .filter((s) => s.serviceDate >= today)
      .slice()
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate))
    // Открываем после данных — иначе Dialog фокусирует close до появления CTA.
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
  try {
    if (await songInSetlist(setlist.id, song.value.id)) {
      toast.add({
        severity: 'info',
        summary: t('setlist.alreadyIn'),
        detail: sessionTitle(setlist.title),
        life: 2500,
      })
      pickerVisible.value = false
      return
    }

    const overrideKey = viewKey.value !== song.value.key ? viewKey.value : null
    await addSongToSetlist(setlist.id, song.value.id, overrideKey)
    pickerVisible.value = false
    toast.add({
      severity: 'success',
      summary: t('setlist.added'),
      detail: sessionTitle(setlist.title),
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

const { revealEditable } = useHeaderEditableTitle({
  title: () => song.value?.title ?? '',
  canEdit: canEditTitle,
  entityKey: () => song.value?.id ?? id.value,
})
</script>

<template>
  <div
    class="app-page"
    :class="{ 'song-view--placing': placementEditing && viewMode === 'lyricsChords' }"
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
          class="app-header-action app-header-action--chip"
          :aria-label="t('songs.ariaAddToSetlist')"
          @click="openSetlistPicker"
        >
          <AppIcon :name="icons.playlist" />
          <span>{{ t('songs.addToSetShort') }}</span>
        </button>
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
            v-model="viewKey"
            :original="song.key"
            class="song-view__key-stepper"
          />
        </div>

        <PersonalNoteCue
          v-if="showPersonalNote"
          class="song-view__track-note"
          :text="personalTrackNote || null"
          :empty-label="t('song.personalNoteTrackEmpty')"
          :interactive="true"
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

      <AppSection v-if="viewMode === 'chart' && displayChart">
        <ChordStageView
          :chart="displayChart"
          :title="song.title"
          :tempo="libraryTempo"
          :meter="libraryMeter"
          :playlist="stagePlaylist"
          :fullscreen="stageFullscreen"
          :section-notes="personalSectionNotes"
          :notes-editable="showPersonalNote"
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

      <AppSection
        v-else-if="
          (viewMode === 'lyrics' || viewMode === 'lyricsChords') &&
          activeLyricsDoc?.blocks.length
        "
      >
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
          <button
            v-if="showSongManage && viewMode === 'lyricsChords' && !placementEditing && canBuildFromProgression"
            type="button"
            class="song-view__edit-chords"
            :disabled="placementBusy"
            @click="buildChartFromProgression(false)"
          >
            <AppIcon :name="icons.notes" size="1.05rem" />
            {{ t('lyrics.buildFromProgression') }}
          </button>
          <button
            v-else-if="showSongManage && viewMode === 'lyricsChords' && !placementEditing"
            type="button"
            class="song-view__edit-chords"
            @click="startPlacementEdit"
          >
            <AppIcon :name="icons.edit" size="1.05rem" />
            {{ t('lyrics.editPlacement') }}
          </button>
          <template v-if="placementEditing && viewMode === 'lyricsChords'">
            <p class="song-view__lyrics-hint">
              {{ t('lyrics.placeHint') }}
            </p>
            <button
              type="button"
              class="song-view__import-pdf"
              :disabled="importBusy || placementBusy"
              @click="openImportSheet"
            >
              <AppIcon :name="icons.documentText" size="1.05rem" />
              {{ t('lyrics.importPdf') }}
            </button>
          </template>
          <LyricChordView
            :doc="activeLyricsDoc"
            :chart="displayChart ?? song.chordChart"
            :show-chords="viewMode === 'lyricsChords'"
            :editable="placementEditing && viewMode === 'lyricsChords'"
            @update:doc="onPlacementDocUpdate"
          />
        </div>
      </AppSection>
      <AppSection
        v-else-if="(viewMode === 'lyrics' || viewMode === 'lyricsChords') && song.lyrics"
      >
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
            <LyricChordView
              v-if="activeLyricsDoc?.blocks.length"
              :doc="activeLyricsDoc"
              :chart="displayChart ?? song.chordChart"
              :show-chords="viewMode === 'lyricsChords'"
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

      <div v-if="showSongManage && !placementEditing" class="song-view__footer">
        <NuxtLink
          :to="{
            path: `/songs/${song.id}/edit`,
            query: {
              ...(fromPath ? { from: fromPath } : {}),
              ...(typeof route.query.key === 'string' ? { key: route.query.key } : {}),
            },
          }"
          class="song-view__edit"
        >
          <AppIcon :name="icons.edit" size="1.05rem" />
          {{ t('common.edit') }}
        </NuxtLink>
      </div>

      <Teleport v-if="placementEditing && viewMode === 'lyricsChords'" to=".app-shell">
        <div class="song-view__place-cta">
          <div class="song-view__place-cta-inner">
            <button type="button" class="song-view__place-auto" @click="autoPlaceAll">
              {{ t('lyrics.autoPlace') }}
            </button>
            <div class="song-view__place-actions">
              <button type="button" class="song-view__place-cancel" @click="cancelPlacementEdit">
                {{ t('common.cancel') }}
              </button>
              <button
                type="button"
                class="song-view__place-save"
                :disabled="placementBusy"
                @click="savePlacement"
              >
                <AppIcon :name="icons.save" size="1.1rem" />
                {{ t('lyrics.savePlacement') }}
              </button>
            </div>
          </div>
        </div>
      </Teleport>

      <AppTopSheet
        v-model:open="personalNoteOpen"
        :title="personalNoteSheetTitle"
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

      <AppTopSheet
        v-model:open="importSheetOpen"
        :title="t('lyrics.importSheetTitle')"
        :confirm-label="t('lyrics.importConfirm')"
        :confirm-disabled="!importConfirmEnabled"
        @dismiss="closeImportSheet"
        @confirm="confirmImportPdf"
      >
        <AppSegmentedControl
          class="song-view__import-modes"
          :model-value="importMode"
          :options="importModeOptions"
          :aria-label="t('lyrics.importModeAria')"
          @update:model-value="importMode = $event"
        />

        <input
          ref="importFileInput"
          class="song-view__import-file-input"
          type="file"
          accept="application/pdf,.pdf"
          @change="onImportFileChange"
        >
        <button
          type="button"
          class="song-view__import-pick"
          :disabled="importBusy"
          :title="importFile?.name"
          @click="pickImportFile"
        >
          <AppIcon :name="icons.documentText" size="1.05rem" />
          <span class="song-view__import-pick-label">
            <template v-if="importFileNameParts">
              <span class="song-view__import-pick-head">{{ importFileNameParts.head }}</span>
              <span
                v-if="importFileNameParts.tail"
                class="song-view__import-pick-tail"
              >{{ importFileNameParts.tail }}</span>
            </template>
            <template v-else>{{ t('lyrics.importPickFile') }}</template>
          </span>
        </button>
      </AppTopSheet>

      <AppTopSheet
        v-model:open="pickerVisible"
        :title="t('songs.addToSetlistDialog')"
        expanded
      >
        <AppLoading v-if="pickerLoading" />
        <AppEmptyState
          v-else-if="!upcomingSetlists.length"
          compact
          :title="t('songs.noUpcomingSetlists')"
          :description="t('songs.noUpcomingHint')"
        >
          <template #action>
            <button
              type="button"
              class="song-view__picker-cta"
              autofocus
              @click="openCreateSetlistFromPicker"
            >
              <AppIcon :name="icons.add" size="1.1rem" />
              {{ t('common.create') }}
            </button>
          </template>
        </AppEmptyState>
        <AppSurfaceList v-else>
          <button
            v-for="(item, index) in upcomingSetlists"
            :key="item.id"
            type="button"
            class="song-view__picker-row"
            :autofocus="index === 0"
            :disabled="pickerBusy"
            @click="addToSetlist(item)"
          >
            <span class="song-view__picker-title">{{ sessionTitle(item.title) }}</span>
            <span class="song-view__picker-date">{{ formatSetlistDate(item.serviceDate) }}</span>
          </button>
        </AppSurfaceList>
      </AppTopSheet>

      <CreateSetlistSheet ref="createSetlistSheet" v-model:open="createSetlistOpen" />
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

.song-view--placing {
  /* Место под sticky CTA: auto + cancel/save */
  padding-bottom: calc(7.25rem + var(--app-space-5));
}

.song-view__edit-chords {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  width: 100%;
  min-height: var(--app-touch-min);
  margin-bottom: var(--app-space-3);
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-accent-text);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color var(--app-duration) var(--app-ease),
    transform var(--app-duration) var(--app-ease);
}

.song-view__edit-chords:active {
  background: var(--app-press);
  transform: scale(0.98);
}

.song-view__lyrics-hint {
  margin: 0 0 0.65rem;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
  line-height: 1.35;
}

.song-view__mode-empty {
  margin: 0;
  padding: var(--app-space-3) 0;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
  line-height: 1.4;
  text-align: center;
}

.song-view__import-pdf {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  width: 100%;
  min-height: 2.5rem;
  margin-bottom: var(--app-space-3);
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: transparent;
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.song-view__import-pdf:active {
  background: var(--app-press);
}

.song-view__import-pdf:disabled {
  opacity: 0.5;
  cursor: default;
}

.song-view__import-modes {
  width: 100%;
  margin-bottom: var(--app-space-2);
}

.song-view__import-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.song-view__import-pick {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  width: 100%;
  min-width: 0;
  min-height: 2.75rem;
  padding: 0 0.85rem;
  border: 1px dashed var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.song-view__import-pick :deep(svg) {
  flex-shrink: 0;
}

.song-view__import-pick-label {
  display: inline-flex;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
}

.song-view__import-pick-head {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-view__import-pick-tail {
  flex-shrink: 0;
  white-space: nowrap;
}

.song-view__import-pick:disabled {
  opacity: 0.5;
  cursor: default;
}

.song-view__place-cta {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(
    var(--app-tabbar-clearance, 3.75rem) + var(--app-keyboard-inset, 0px)
  );
  z-index: 6;
  padding: var(--app-space-2)
    calc(var(--app-safe-right) + var(--app-page-inline))
    var(--app-space-3)
    calc(var(--app-safe-left) + var(--app-page-inline));
  background: linear-gradient(
    to top,
    var(--app-bg) 70%,
    color-mix(in srgb, var(--app-bg) 0%, transparent)
  );
  pointer-events: none;
}

.song-view__place-cta-inner {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  max-width: var(--app-page-max);
  margin-inline: auto;
  pointer-events: auto;
}

.song-view__place-auto {
  appearance: none;
  align-self: center;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 600;
  padding: 0.35rem 0.75rem;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: color var(--app-duration) var(--app-ease);
}

@media (hover: hover) and (pointer: fine) {
  .song-view__place-auto:hover {
    color: var(--app-accent-text);
  }
}

.song-view__place-auto:active {
  color: var(--app-accent-text);
}

.song-view__place-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--app-space-2);
}

.song-view__place-cancel,
.song-view__place-save {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.875rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color var(--app-duration) var(--app-ease),
    transform var(--app-duration) var(--app-ease),
    opacity var(--app-duration) var(--app-ease);
}

.song-view__place-cancel {
  background: var(--app-surface);
  color: var(--app-accent-text);
}

.song-view__place-save {
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

.song-view__place-cancel:active,
.song-view__place-save:active {
  transform: scale(0.98);
}

.song-view__place-save:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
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

.song-view__footer {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  margin-top: auto;
  padding-top: var(--app-space-4);
}

.song-view__edit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  width: 100%;
  min-height: var(--app-touch-min);
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-accent-text);
  font: inherit;
  font-weight: 650;
  text-decoration: none;
  cursor: pointer;
}

.song-view__picker-row {
  position: relative;
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
  min-height: 3.25rem;
  padding: var(--app-space-3) var(--app-page-inline);
  border: 0;
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.song-view__picker-row:not(:last-child)::after {
  content: '';
  position: absolute;
  left: var(--app-page-inline);
  right: 0;
  bottom: 0;
  height: var(--app-hairline);
  background: var(--app-border);
}

.song-view__picker-row:disabled {
  opacity: 0.6;
  cursor: wait;
}

.song-view__picker-title {
  font-weight: 650;
  letter-spacing: -0.01em;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.song-view__picker-date {
  flex-shrink: 0;
  font-size: var(--app-text-xs);
  font-weight: 700;
  color: var(--app-accent-text);
  padding: 0.2rem 0.5rem;
  border-radius: var(--app-control-radius);
  background: var(--app-accent-muted);
}

.song-view__picker-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  min-height: 2.5rem;
  padding: 0 1.1rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}
</style>
