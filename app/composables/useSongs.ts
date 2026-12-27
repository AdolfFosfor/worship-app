import { appT, errorMessage } from '~/utils/errors'
import type { DbSong, Json, Song, SongInput } from '~~/shared/types'
import {
  libraryFiltersActive,
  normalizeArtist,
  normalizeLibraryFilters,
  normalizeSongTags,
  normalizeTimeSignature,
  TEMPO_BPM,
  type SongLibraryFilters,
} from '~~/shared/songs/library'
import { mapSong } from '~/utils/mappers'
import { soundingKey } from '~/utils/music/capo'
import { serializeChart } from '~/utils/music/chart'
import { normalizeLyricsDoc, parsePlainLyrics, serializeLyricsDoc } from '~/utils/music/lyrics'
import { normalizePlainSheet } from '~/utils/music/plainChordSheet'
import { songDisplaySoundingKey } from '~/utils/music/displayMode'
import { localTodayKey, shiftIsoDay } from '~/utils/dates'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { isNetworkFailure, isBrowserOffline, withNetworkTimeout } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  isLocalViewOnly,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'

interface SongFetchOptions {
  search?: string
  filters?: Partial<SongLibraryFilters>
}

export interface SongLibraryFacets {
  themes: string[]
  timeSignatures: string[]
}

function toJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json
}

function songWritePayload(input: SongInput) {
  const chart = input.chordChart ?? null
  const hasChart = Boolean(chart?.sections?.length)
  const bpm = input.bpm
  const lyricsDoc = normalizeLyricsDoc(input.lyricsDoc) ?? parsePlainLyrics(input.lyrics ?? '', chart, null)

  return {
    title: input.title.trim(),
    artist: normalizeArtist(input.artist),
    key: input.key,
    capo: Math.max(0, Math.min(11, Math.round(input.capo ?? 0))),
    bpm: bpm == null || !Number.isFinite(bpm) ? null : Math.max(30, Math.min(300, Math.round(bpm))),
    types: normalizeSongTags(input.types),
    themes: normalizeSongTags(input.themes),
    time_signature: normalizeTimeSignature(input.timeSignature),
    chords: (hasChart ? serializeChart(chart) : null) ?? (input.chords?.trim() || null),
    chord_chart: hasChart ? toJson(chart) : null,
    lyrics: (lyricsDoc ? serializeLyricsDoc(lyricsDoc) : null) || input.lyrics?.trim() || null,
    lyrics_doc: lyricsDoc ? toJson(lyricsDoc) : null,
    ...(input.chordSheet !== undefined ? { chord_sheet: normalizePlainSheet(input.chordSheet) } : {}),
    ...(input.chordSheetKey !== undefined ? { chord_sheet_key: input.chordSheetKey?.trim() || null } : {}),
    youtube_url: input.youtubeUrl?.trim() || null,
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

const byTitle = (a: Song, b: Song) => a.title.localeCompare(b.title, 'ru')

function soundingKeys(filters: SongLibraryFilters) {
  return [...new Set(filters.keys.map((key) => soundingKey(key, 0)))]
}

/** Те же правила, что `song_activity_ids`: только прошедшие опубликованные служения. */
function localActivitySongIds(kinds: SongLibraryFilters['activity']): Set<string> {
  const today = localTodayKey()
  const plays = new Map<string, string[]>()
  for (const setlist of Object.values(useSetlistCache().setlistById.value)) {
    if (setlist.status !== 'published' || setlist.serviceDate >= today) continue
    for (const songId of new Set(setlist.items.map((item) => item.songId))) {
      const dates = plays.get(songId) ?? []
      dates.push(setlist.serviceDate)
      plays.set(songId, dates)
    }
  }

  const yearAgo = shiftIsoDay(today, -365)
  const staleFirstBefore = shiftIsoDay(today, -90)
  const staleLastBefore = shiftIsoDay(today, -60)
  const matched = new Set<string>()
  for (const [songId, dates] of plays) {
    dates.sort()
    const first = dates[0]!
    const last = dates.at(-1)!
    const frequent = kinds.includes('frequent') && dates.filter((date) => date >= yearAgo).length >= 3
    const isNew = kinds.includes('new') && first >= yearAgo
    const stale = kinds.includes('stale') && dates.length >= 2 && first < staleFirstBefore && last <= staleLastBefore
    if (frequent || isNew || stale) matched.add(songId)
  }
  return matched
}

function filterLocalSongs(library: Song[], search: string, filters: SongLibraryFilters, plain: boolean) {
  const needle = search.toLowerCase()
  const keys = new Set(soundingKeys(filters))
  const activityIds = filters.activity.length ? localActivitySongIds(filters.activity) : null
  return library
    .filter((song) => {
      if (activityIds && !activityIds.has(song.id)) return false
      if (needle && !`${song.title} ${song.artist ?? ''}`.toLowerCase().includes(needle)) return false
      if (filters.types.length && !filters.types.some((type) => song.types.includes(type))) return false
      if (filters.themes.length && !filters.themes.some((theme) => song.themes.includes(theme))) return false
      if (filters.timeSignatures.length && !(song.timeSignature && filters.timeSignatures.includes(song.timeSignature))) {
        return false
      }
      if (keys.size && !keys.has(songDisplaySoundingKey(song, plain))) return false
      if (filters.tempos.length) {
        const bpm = song.bpm
        return bpm != null && filters.tempos.some((tempo) => bpm >= TEMPO_BPM[tempo].min && bpm <= TEMPO_BPM[tempo].max)
      }
      return true
    })
    .sort(byTitle)
}

function cachedSongs(workspaceId: string): Song[] {
  return Object.values(useSongCache().songById.value).filter((song) => song.workspaceId === workspaceId)
}

async function localSongs(workspaceId: string): Promise<Song[]> {
  const songs = cachedSongs(workspaceId)
  if (songs.length) return songs
  const userId = useAuthStore().user?.id
  if (!userId) return []
  const snapshot = await hydrateOfflineSnapshot(userId)
  return (snapshot?.songs ?? []).filter((song) => song.workspaceId === workspaceId)
}

function queryError(error: { message?: string; code?: string }): Error {
  if (error.code === 'PGRST116') return new Error(appT('errors.saveForbidden'))
  if (error.code === 'PGRST301' || /jwt|session|auth/i.test(error.message ?? '')) {
    return new Error(appT('auth.sessionExpired'))
  }
  return new Error(error.message || appT('common.genericError'))
}

async function requireAuthSession() {
  const { data, error } = await getSupabaseBrowserClient().auth.getSession()
  if (error) throw queryError(error)
  if (!data.session) throw new Error(appT('auth.sessionExpired'))
}

export function useSongs() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const offline = useOfflineMode()
  const { songsComplete } = useOfflineLibraryState()
  const { peekSong, rememberSong, rememberSongs, forgetSong } = useSongCache()
  const songs = ref<Song[]>(workspace.workspace ? cachedSongs(workspace.workspace.id).sort(byTitle) : [])
  const facets = ref<SongLibraryFacets>({ themes: [], timeSignatures: [] })
  const loading = ref(false)
  const error = ref<string | null>(null)
  let fetchSeq = 0

  function afterSongWrite() {
    // Сет-листы кэшируют вложенную песню — тоже инвалидируем
    bumpAllRevisions()
    scheduleOfflinePersist()
  }

  async function fetchSongs(query: SongFetchOptions = {}, opts?: { quiet?: boolean }): Promise<Song[]> {
    const gen = ++fetchSeq
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) {
      songs.value = []
      loading.value = false
      return songs.value
    }

    const search = query.search?.trim() ?? ''
    const filters = normalizeLibraryFilters(query.filters)
    const quiet = Boolean(opts?.quiet)
    if (!quiet) loading.value = true
    error.value = null
    try {
      await ensureOfflineCache()
      if (songsComplete.value && (!filters.activity.length || isBrowserOffline())) {
        const library = await localSongs(workspaceId)
        if (library.length) {
          songs.value = filterLocalSongs(library, search, filters, workspace.baktishtStyle)
          if (isBrowserOffline()) {
            offline.markServingLocal()
            return songs.value
          }
          if (!quiet) {
            loading.value = false
            void fetchSongs(query, { quiet: true }).catch(() => undefined)
            return songs.value
          }
        }
      }

      const supabase = getSupabaseBrowserClient()
      let q = supabase.from('songs').select('*').eq('workspace_id', workspaceId).order('title', { ascending: true })

      if (search) q = q.or(`${ilikeOr('title', search)},${ilikeOr('artist', search)}`)
      if (filters.types.length) q = q.overlaps('types', filters.types)
      if (filters.themes.length) q = q.overlaps('themes', filters.themes)
      if (filters.timeSignatures.length) q = q.in('time_signature', filters.timeSignatures)
      if (filters.keys.length) {
        q = q.in(workspace.baktishtStyle ? 'chord_sheet_sounding_key' : 'sounding_key', soundingKeys(filters))
      }
      if (filters.tempos.length) {
        q = q.or(
          filters.tempos
            .map((tempo) => `and(bpm.gte.${TEMPO_BPM[tempo].min},bpm.lte.${TEMPO_BPM[tempo].max})`)
            .join(','),
        )
      }
      if (filters.activity.length) {
        const { data: activityIds, error: activityError } = await supabase.rpc('song_activity_ids', {
          p_workspace_id: workspaceId,
          p_kinds: filters.activity,
          p_today: localTodayKey(),
        })
        if (activityError) throw activityError
        const ids = stringList(activityIds)
        if (!ids.length) {
          if (gen === fetchSeq) songs.value = []
          return songs.value
        }
        q = q.in('id', ids)
      }

      const { data, error: qError } = await q
      if (qError) throw qError
      if (gen !== fetchSeq) return songs.value
      songs.value = ((data ?? []) as DbSong[]).map(mapSong)
      rememberSongs(songs.value)
      if (!search && !libraryFiltersActive(filters)) songsComplete.value = true
      offline.markNetworkOk()
      scheduleOfflinePersist()
      return songs.value
    } catch (e) {
      if (gen !== fetchSeq) return songs.value
      if (isNetworkFailure(e)) {
        const library = await localSongs(workspaceId)
        if (library.length) {
          songs.value = filterLocalSongs(library, search, filters, workspace.baktishtStyle)
          rememberSongs(library)
          offline.markServingLocal()
          return songs.value
        }
      }
      error.value = errorMessage(e, appT('common.loadFailed'))
      throw e
    } finally {
      if (!quiet && gen === fetchSeq) loading.value = false
    }
  }

  async function fetchLibraryFacetsFromNetwork(workspaceId: string) {
    const { data, error: qError } = await getSupabaseBrowserClient().rpc('song_library_facets', {
      p_workspace_id: workspaceId,
    })
    if (qError) throw qError
    const raw = (data ?? {}) as { themes?: unknown; timeSignatures?: unknown }
    facets.value = { themes: stringList(raw.themes), timeSignatures: stringList(raw.timeSignatures) }
  }

  async function fetchLibraryFacets() {
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) {
      facets.value = { themes: [], timeSignatures: [] }
      return
    }

    const applyLocalFacets = async () => {
      const cached = await localSongs(workspaceId)
      if (!cached.length) return false
      facets.value = {
        themes: [...new Set(cached.flatMap((song) => song.themes))].sort(),
        timeSignatures: [...new Set(cached.flatMap((song) => song.timeSignature || []))].sort(),
      }
      return true
    }

    await ensureOfflineCache()
    if (songsComplete.value && (await applyLocalFacets())) {
      if (isBrowserOffline()) offline.markServingLocal()
      else void fetchLibraryFacetsFromNetwork(workspaceId).catch(() => undefined)
      return
    }

    try {
      await fetchLibraryFacetsFromNetwork(workspaceId)
    } catch {
      if (await applyLocalFacets()) offline.markServingLocal()
    }
  }

  async function readLocalSong(id: string) {
    const cached = peekSong(id)
    if (cached) return cached
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) return null
    const found = (await localSongs(workspaceId)).find((song) => song.id === id) ?? null
    if (found) rememberSong(found)
    return found
  }

  async function getSong(id: string, opts?: { force?: boolean }): Promise<Song> {
    await ensureOfflineCache()
    const cachedNow = await readLocalSong(id)
    const serveLocal = isLocalViewOnly()
    if (cachedNow && (!opts?.force || serveLocal)) {
      if (serveLocal) offline.markServingLocal()
      else void getSong(id, { force: true }).catch(() => undefined)
      return cachedNow
    }
    try {
      const query = getSupabaseBrowserClient().from('songs').select('*').eq('id', id).single()
      const { data, error: qError } = await withNetworkTimeout(Promise.resolve(query), cachedNow ? 3500 : 10000)
      if (qError) throw qError
      const song = mapSong(data as DbSong)
      rememberSong(song)
      scheduleOfflinePersist()
      return song
    } catch (e) {
      const cached = isNetworkFailure(e) || isLocalViewOnly() ? await readLocalSong(id) : null
      if (!cached) throw e
      offline.markServingLocal()
      return cached
    }
  }

  async function createSong(input: SongInput) {
    assertWritable()
    await requireAuthSession()
    if (!workspace.workspace || !auth.user) throw new Error(appT('errors.noWorkspace'))

    const { data, error: qError } = await getSupabaseBrowserClient()
      .from('songs')
      .insert({ workspace_id: workspace.workspace.id, ...songWritePayload(input), created_by: auth.user.id })
      .select('*')
      .single()
    if (qError) throw queryError(qError)
    const song = mapSong(data as DbSong)
    songs.value = [...songs.value, song].sort(byTitle)
    rememberSong(song)
    afterSongWrite()
    return song
  }

  async function updateSong(id: string, input: SongInput) {
    assertWritable()
    await requireAuthSession()
    const { data, error: qError } = await getSupabaseBrowserClient()
      .from('songs')
      .update(songWritePayload(input))
      .eq('id', id)
      .select('*')
      .single()
    if (qError) throw queryError(qError)
    const song = mapSong(data as DbSong)
    songs.value = songs.value.map((s) => (s.id === id ? song : s))
    rememberSong(song)
    useSetlistCache().patchSongInSetlists(song)
    afterSongWrite()
    return song
  }

  async function deleteSong(id: string) {
    assertWritable()
    const { error: qError } = await getSupabaseBrowserClient().from('songs').delete().eq('id', id)
    if (qError) throw qError
    songs.value = songs.value.filter((s) => s.id !== id)
    forgetSong(id)
    afterSongWrite()
  }

  return { songs, facets, loading, error, fetchSongs, fetchLibraryFacets, getSong, createSong, updateSong, deleteSong }
}
