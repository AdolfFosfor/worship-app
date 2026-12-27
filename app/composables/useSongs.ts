import type { DbSong, Json, Song, SongInput } from '~~/shared/types'
import {
  normalizeArtist,
  normalizeLibraryFilters,
  normalizeThemes,
  normalizeTimeSignature,
  normalizeTypes,
  TEMPO_BPM,
  type SongLibraryFilters,
} from '~~/shared/songs/library'
import { mapSong } from '~/utils/mappers'
import { soundingKey } from '~/utils/music/capo'
import { serializeChart } from '~/utils/music/chart'
import { normalizeLyricsDoc, parsePlainLyrics, serializeLyricsDoc } from '~/utils/music/lyrics'
import { normalizePlainSheet } from '~/utils/music/plainChordSheet'
import { songDisplaySoundingKey } from '~/utils/music/displayMode'
import { localTodayKey } from '~/utils/dates'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { useSetlistsRevision } from '~/composables/useSetlists'
import { isNetworkFailure, isBrowserOffline, withNetworkTimeout } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  shouldServeLocalCache,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'

export interface SongFetchOptions {
  search?: string
  filters?: Partial<SongLibraryFilters>
}

export interface SongLibraryFacets {
  themes: string[]
  timeSignatures: string[]
}

/** KeepAlive-страницы подтягивают данные, когда revision изменился. */
export function useSongsRevision() {
  const revision = useState('songs-data-revision', () => 0)

  function bumpSongsRevision() {
    revision.value += 1
  }

  function syncSongsOnActivate(reload: () => void | Promise<void>) {
    const seen = ref(revision.value)

    onActivated(() => {
      if (seen.value === revision.value) return
      seen.value = revision.value
      void reload()
    })

    return {
      markSongsSynced() {
        seen.value = revision.value
      },
    }
  }

  return { songsRevision: revision, bumpSongsRevision, syncSongsOnActivate }
}

function songWritePayload(input: SongInput) {
  const chart = input.chordChart ?? null
  const hasChart = Boolean(chart?.sections?.length)
  const plainChart = hasChart ? (JSON.parse(JSON.stringify(chart)) as Json) : null
  const chordsFromChart = hasChart ? serializeChart(chart) : null
  const bpmRaw = input.bpm
  const bpm =
    bpmRaw == null || !Number.isFinite(bpmRaw)
      ? null
      : Math.max(30, Math.min(300, Math.round(bpmRaw)))

  const lyricsDoc =
    normalizeLyricsDoc(input.lyricsDoc) ??
    parsePlainLyrics(input.lyrics ?? '', input.chordChart ?? null, null)
  const lyricsPlain =
    (lyricsDoc ? serializeLyricsDoc(lyricsDoc) : null) ||
    (input.lyrics?.trim() || null)

  return {
    title: input.title.trim(),
    artist: normalizeArtist(input.artist),
    key: input.key,
    capo: Math.max(0, Math.min(11, Math.round(input.capo ?? 0))),
    bpm,
    types: normalizeTypes(input.types),
    themes: normalizeThemes(input.themes),
    time_signature: normalizeTimeSignature(input.timeSignature),
    chords: chordsFromChart ?? (input.chords?.trim() || null),
    chord_chart: plainChart,
    lyrics: lyricsPlain,
    lyrics_doc: lyricsDoc ? (JSON.parse(JSON.stringify(lyricsDoc)) as Json) : null,
    ...(input.chordSheet !== undefined
      ? { chord_sheet: normalizePlainSheet(input.chordSheet) }
      : {}),
    ...(input.chordSheetKey !== undefined
      ? { chord_sheet_key: input.chordSheetKey?.trim() || null }
      : {}),
    youtube_url: input.youtubeUrl?.trim() || null,
  }
}

function resolveFetchOptions(query?: string | SongFetchOptions): {
  search: string
  filters: SongLibraryFilters
} {
  if (typeof query === 'string' || query == null) {
    return { search: query?.trim() ?? '', filters: normalizeLibraryFilters(null) }
  }
  return {
    search: query.search?.trim() ?? '',
    filters: normalizeLibraryFilters(query.filters),
  }
}

/** PostgREST `or` value: `*` is the wildcard, quotes keep commas and dots literal. */
function ilikeOr(column: string, raw: string): string {
  const escaped = raw
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '""')
    .replace(/\*/g, '\\*')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
  return `${column}.ilike."*${escaped}*"`
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0)
}

function songMatchesLocal(
  song: Song,
  search: string,
  filters: SongLibraryFilters,
): boolean {
  if (search) {
    const needle = search.toLowerCase()
    const hay = `${song.title} ${song.artist ?? ''}`.toLowerCase()
    if (!hay.includes(needle)) return false
  }
  if (filters.types.length && !filters.types.some((type) => song.types.includes(type))) {
    return false
  }
  if (filters.themes.length && !filters.themes.some((theme) => song.themes.includes(theme))) {
    return false
  }
  if (
    filters.timeSignatures.length &&
    (!song.timeSignature || !filters.timeSignatures.includes(song.timeSignature))
  ) {
    return false
  }
  if (filters.keys.length) {
    const sounding = songDisplaySoundingKey(song, useWorkspaceStore().baktishtStyle)
    const wanted = new Set(filters.keys.map((key) => soundingKey(key, 0)))
    if (!wanted.has(sounding)) return false
  }
  if (filters.tempos.length) {
    if (song.bpm == null) return false
    const tempoOk = filters.tempos.some((tempo) => {
      const range = TEMPO_BPM[tempo]
      return song.bpm! >= range.min && song.bpm! <= range.max
    })
    if (!tempoOk) return false
  }
  return true
}

/** Те же правила, что `song_activity_ids`: только прошедшие опубликованные служения. */
function localActivitySongIds(kinds: SongLibraryFilters['activity']): Set<string> {
  const today = localTodayKey()
  const plays = new Map<string, string[]>()
  for (const setlist of Object.values(useSetlistCache().setlistById.value)) {
    if (setlist.status !== 'published' || setlist.serviceDate >= today) continue
    const seen = new Set<string>()
    for (const item of setlist.items) {
      const songId = item.songId || item.song.id
      if (seen.has(songId)) continue
      seen.add(songId)
      const dates = plays.get(songId) ?? []
      dates.push(setlist.serviceDate)
      plays.set(songId, dates)
    }
  }

  const yearAgo = shiftLocalDate(today, -365)
  const staleFirstBefore = shiftLocalDate(today, -90)
  const staleLastBefore = shiftLocalDate(today, -60)
  const matched = new Set<string>()
  for (const [songId, dates] of plays) {
    const sorted = [...dates].sort()
    const first = sorted[0]!
    const last = sorted[sorted.length - 1]!
    const count12m = dates.filter((date) => date >= yearAgo).length
    const frequent = kinds.includes('frequent') && count12m >= 3
    const isNew = kinds.includes('new') && first >= yearAgo && first < today
    const stale = kinds.includes('stale')
      && dates.length >= 2
      && first < staleFirstBefore
      && last <= staleLastBefore
    if (frequent || isNew || stale) matched.add(songId)
  }
  return matched
}

function shiftLocalDate(today: string, days: number): string {
  const [year, month, day] = today.split('-').map(Number)
  const date = new Date(year!, (month ?? 1) - 1, (day ?? 1) + days)
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

async function localSongs(workspaceId: string): Promise<Song[]> {
  const { songById } = useSongCache()
  let songs = Object.values(songById.value).filter((song) => song.workspaceId === workspaceId)
  if (songs.length) return songs
  const auth = useAuthStore()
  if (!auth.user) return []
  const snapshot = await hydrateOfflineSnapshot(auth.user.id)
  songs = (snapshot?.songs ?? []).filter((song) => song.workspaceId === workspaceId)
  return songs
}

function queryErrorMessage(error: { message?: string; code?: string } | null | undefined): string {
  if (!error) return 'Неизвестная ошибка'
  if (error.code === 'PGRST116') {
    return 'Не удалось сохранить — нет прав или сессия истекла. Войдите снова.'
  }
  if (error.code === 'PGRST301' || /jwt|session|auth/i.test(error.message ?? '')) {
    return 'Сессия истекла — войдите снова'
  }
  return error.message || 'Ошибка запроса'
}

async function requireAuthSession() {
  const supabase = getSupabaseBrowserClient()
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new Error(queryErrorMessage(error))
  if (!data.session) throw new Error('Сессия истекла — войдите снова')
  return data.session
}

export function useSongs() {
  const { bumpSongsRevision } = useSongsRevision()
  const { bumpSetlistsRevision } = useSetlistsRevision()
  const { peekSong, rememberSong, rememberSongs, forgetSong } = useSongCache()
  const songs = ref<Song[]>([])
  const workspaceForSeed = useWorkspaceStore()
  if (workspaceForSeed.workspace) {
    const seeded = Object.values(useSongCache().songById.value)
      .filter((song) => song.workspaceId === workspaceForSeed.workspace?.id)
      .sort((a, b) => a.title.localeCompare(b.title, 'ru'))
    if (seeded.length) songs.value = seeded
  }
  const facets = ref<SongLibraryFacets>({ themes: [], timeSignatures: [] })
  const loading = ref(false)
  const error = ref<string | null>(null)
  let fetchSeq = 0

  function bumpSongDependents() {
    bumpSongsRevision()
    // Сет-листы кэшируют вложенную песню — тоже инвалидируем
    bumpSetlistsRevision()
  }

  async function fetchSongs(
    query?: string | SongFetchOptions,
    opts?: { quiet?: boolean },
  ) {
    const workspace = useWorkspaceStore()
    const gen = ++fetchSeq
    if (!workspace.workspace) {
      songs.value = []
      loading.value = false
      return []
    }

    const { search, filters } = resolveFetchOptions(query)
    const showLoading = !opts?.quiet
    if (showLoading) loading.value = true
    error.value = null
    await ensureOfflineCache()
    const libraryState = useOfflineLibraryState()
    if (libraryState.songsComplete.value && (!filters.activity.length || isBrowserOffline())) {
      const library = await localSongs(workspace.workspace.id)
      if (library.length) {
        const activityIds = filters.activity.length
          ? localActivitySongIds(filters.activity)
          : null
        songs.value = library
          .filter((song) => songMatchesLocal(song, search, filters))
          .filter((song) => !activityIds || activityIds.has(song.id))
          .sort((a, b) => a.title.localeCompare(b.title, 'ru'))
        if (isBrowserOffline()) {
          useOfflineMode().markServingLocal()
          if (showLoading) loading.value = false
          return songs.value
        }
        if (!opts?.quiet) {
          if (showLoading) loading.value = false
          void fetchSongs(query, { quiet: true })
          return songs.value
        }
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      let q = supabase
        .from('songs')
        .select('*')
        .eq('workspace_id', workspace.workspace.id)
        .order('title', { ascending: true })

      if (search) {
        q = q.or(`${ilikeOr('title', search)},${ilikeOr('artist', search)}`)
      }
      if (filters.types.length) q = q.overlaps('types', filters.types)
      if (filters.themes.length) q = q.overlaps('themes', filters.themes)
      if (filters.timeSignatures.length) q = q.in('time_signature', filters.timeSignatures)
      if (filters.keys.length) {
        const sounding = [...new Set(filters.keys.map((key) => soundingKey(key, 0)))]
        q = q.in(workspace.baktishtStyle ? 'chord_sheet_sounding_key' : 'sounding_key', sounding)
      }
      if (filters.tempos.length) {
        const tempoOr = filters.tempos
          .map((tempo) => {
            const range = TEMPO_BPM[tempo]
            return `and(bpm.gte.${range.min},bpm.lte.${range.max})`
          })
          .join(',')
        q = q.or(tempoOr)
      }
      if (filters.activity.length) {
        const { data: activityIds, error: activityError } = await supabase.rpc(
          'song_activity_ids',
          {
            p_workspace_id: workspace.workspace.id,
            p_kinds: filters.activity,
            p_today: localTodayKey(),
          },
        )
        if (activityError) throw activityError
        const ids = stringList(activityIds)
        if (!ids.length) {
          if (gen !== fetchSeq) return songs.value
          songs.value = []
          return []
        }
        q = q.in('id', ids)
      }

      const { data, error: qError } = await q
      if (qError) throw qError
      if (gen !== fetchSeq) return songs.value
      songs.value = ((data ?? []) as DbSong[]).map(mapSong)
      rememberSongs(songs.value)
      if (!search && !filters.types.length && !filters.themes.length && !filters.keys.length && !filters.tempos.length && !filters.timeSignatures.length && !filters.activity.length) {
        useOfflineLibraryState().songsComplete.value = true
      }
      useOfflineMode().markNetworkOk()
      scheduleOfflinePersist()
      return songs.value
    } catch (e) {
      if (gen !== fetchSeq) return songs.value
      if (isNetworkFailure(e) && workspace.workspace) {
        const library = await localSongs(workspace.workspace.id)
        if (library.length) {
          const activityIds = filters.activity.length
            ? localActivitySongIds(filters.activity)
            : null
          const cached = library
            .filter((song) => songMatchesLocal(song, search, filters))
            .filter((song) => !activityIds || activityIds.has(song.id))
            .sort((a, b) => a.title.localeCompare(b.title, 'ru'))
          songs.value = cached
          rememberSongs(library)
          useOfflineMode().markServingLocal()
          error.value = null
          return songs.value
        }
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить песни'
      throw e
    } finally {
      if (showLoading && gen === fetchSeq) loading.value = false
    }
  }

  async function fetchLibraryFacets() {
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) {
      facets.value = { themes: [], timeSignatures: [] }
      return facets.value
    }

    const applyLocalFacets = async () => {
      const cached = await localSongs(workspace.workspace!.id)
      if (!cached.length) return false
      facets.value = {
        themes: [...new Set(cached.flatMap((song) => song.themes))].sort(),
        timeSignatures: [
          ...new Set(cached.map((song) => song.timeSignature).filter((value): value is string => Boolean(value))),
        ].sort(),
      }
      return true
    }

    await ensureOfflineCache()
    if (useOfflineLibraryState().songsComplete.value && await applyLocalFacets()) {
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        return facets.value
      }
      void fetchLibraryFacetsFromNetwork(workspace.workspace.id).catch(() => undefined)
      return facets.value
    }

    try {
      await fetchLibraryFacetsFromNetwork(workspace.workspace.id)
      return facets.value
    } catch {
      if (await applyLocalFacets()) useOfflineMode().markServingLocal()
      return facets.value
    }
  }

  async function fetchLibraryFacetsFromNetwork(workspaceId: string) {
    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase.rpc('song_library_facets', {
      p_workspace_id: workspaceId,
    })
    if (qError) throw qError
    const raw = (data ?? {}) as { themes?: unknown; timeSignatures?: unknown }
    facets.value = {
      themes: stringList(raw.themes),
      timeSignatures: stringList(raw.timeSignatures),
    }
  }

  async function readLocalSong(id: string) {
    const cached = peekSong(id)
    if (cached) return cached
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) return null
    const songs = await localSongs(workspace.workspace.id)
    const found = songs.find((song) => song.id === id) ?? null
    if (found) rememberSong(found)
    return found
  }

  async function getSong(id: string, opts?: { force?: boolean }) {
    await ensureOfflineCache()
    const cachedNow = await readLocalSong(id)
    const serveLocal = shouldServeLocalCache()
    if (cachedNow && (!opts?.force || serveLocal)) {
      if (serveLocal) useOfflineMode().markServingLocal()
      else if (!opts?.force) void getSong(id, { force: true }).catch(() => undefined)
      return cachedNow
    }
    try {
      const supabase = getSupabaseBrowserClient()
      const query = supabase.from('songs').select('*').eq('id', id).single()
      const { data, error: qError } = await withNetworkTimeout(
        Promise.resolve(query),
        cachedNow ? 3500 : 10000,
      )
      if (qError) throw qError
      const song = mapSong(data as DbSong)
      rememberSong(song)
      scheduleOfflinePersist()
      return song
    } catch (e) {
      const cached = await readLocalSong(id)
      if (cached && (isNetworkFailure(e) || shouldServeLocalCache())) {
        useOfflineMode().markServingLocal()
        return cached
      }
      throw e
    }
  }

  async function createSong(input: SongInput) {
    assertWritable()
    const auth = useAuthStore()
    const workspace = useWorkspaceStore()
    await requireAuthSession()
    if (!workspace.workspace || !auth.user) throw new Error('Нет активного workspace')

    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('songs')
      .insert({
        workspace_id: workspace.workspace.id,
        ...songWritePayload(input),
        created_by: auth.user.id,
      })
      .select('*')
      .single()
    if (qError) throw new Error(queryErrorMessage(qError))
    const song = mapSong(data as DbSong)
    songs.value = [...songs.value, song].sort((a, b) => a.title.localeCompare(b.title, 'ru'))
    rememberSong(song)
    bumpSongDependents()
    scheduleOfflinePersist()
    return song
  }

  async function updateSong(id: string, input: SongInput) {
    assertWritable()
    await requireAuthSession()
    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('songs')
      .update(songWritePayload(input))
      .eq('id', id)
      .select('*')
      .single()
    if (qError) throw new Error(queryErrorMessage(qError))
    const song = mapSong(data as DbSong)
    songs.value = songs.value.map((s) => (s.id === id ? song : s))
    rememberSong(song)
    useSetlistCache().patchSongInSetlists(song)
    bumpSongDependents()
    scheduleOfflinePersist()
    return song
  }

  async function deleteSong(id: string) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase.from('songs').delete().eq('id', id)
    if (qError) throw qError
    songs.value = songs.value.filter((s) => s.id !== id)
    forgetSong(id)
    bumpSongDependents()
    scheduleOfflinePersist()
  }

  return {
    songs,
    facets,
    loading,
    error,
    peekSong,
    fetchSongs,
    fetchLibraryFacets,
    getSong,
    createSong,
    updateSong,
    deleteSong,
  }
}
