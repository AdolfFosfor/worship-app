import {
  REPERTOIRE_THRESHOLDS,
  type RepertoirePeriodKey,
} from '~~/shared/repertoire/thresholds'
import type {
  DbRepertoirePulseSummary,
  DbRepertoireSongDetail,
  DbRepertoireSongStat,
  RepertoirePulseSummary,
  RepertoireSongDetail,
  RepertoireSongStat,
} from '~~/shared/types'
import { periodFromKey } from '~/utils/repertoire/period'
import { mapPulseSummary, mapSongDetail, mapSongStat } from '~/utils/repertoire/map'
import { localTodayKey } from '~/utils/dates'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useWorkspaceStore } from '~/stores/workspace'
import { isBrowserOffline, isNetworkFailure } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { useAuthStore } from '~/stores/auth'
import { buildLocalRepertoirePulse } from '~/utils/offline/pulse'

/** KeepAlive / мутации сетов — перезагрузка pulse. */
export function useRepertoirePulseRevision() {
  const revision = useState('repertoire-pulse-revision', () => 0)
  const cachedPeriod = useState<RepertoirePeriodKey | null>('repertoire-pulse-period', () => null)

  function bumpRepertoirePulseRevision() {
    revision.value += 1
    // Не обнуляем summary/songs: иначе активный экран пульса пустеет до reload.
    // Сбрасываем только метку кэша — fetch с force перезапишет данные.
    cachedPeriod.value = null
  }

  function syncRepertoireOnActivate(reload: () => void | Promise<void>) {
    const seen = ref(revision.value)
    /** Пока экран активен: bump (добавление в сет и т.п.) иначе обнуляет кэш без reload. */
    const pageActive = usePageActive()

    function pullIfStale() {
      if (seen.value === revision.value) return
      seen.value = revision.value
      void reload()
    }

    onActivated(() => {
      pullIfStale()
    })

    watch(
      revision,
      () => {
        if (!pageActive.value) return
        pullIfStale()
      },
    )

    return {
      markRepertoireSynced() {
        seen.value = revision.value
      },
    }
  }

  return {
    repertoirePulseRevision: revision,
    bumpRepertoirePulseRevision,
    syncRepertoireOnActivate,
  }
}

export function useRepertoirePulse() {
  const summary = useState<RepertoirePulseSummary | null>('repertoire-pulse-summary', () => null)
  const songs = useState<RepertoireSongStat[] | null>('repertoire-pulse-songs', () => null)
  const cachedPeriod = useState<RepertoirePeriodKey | null>('repertoire-pulse-period', () => null)
  const period = useState<RepertoirePeriodKey>(
    'repertoire-pulse-period-ui',
    () => REPERTOIRE_THRESHOLDS.defaultPeriod,
  )
  const loadingSummary = ref(false)
  const loadingSongs = ref(false)
  const loadingDetail = ref(false)
  const error = ref<string | null>(null)

  function boundsFor(p: RepertoirePeriodKey = period.value) {
    return periodFromKey(p, localTodayKey())
  }

  function cacheMatches(p: RepertoirePeriodKey) {
    return cachedPeriod.value === p
  }

  async function fetchSummary(opts?: { force?: boolean; period?: RepertoirePeriodKey }) {
    const workspace = useWorkspaceStore()
    const nextPeriod = opts?.period ?? period.value
    if (!workspace.workspace) {
      summary.value = null
      return null
    }

    await ensureOfflineCache()
    if (summary.value && cacheMatches(nextPeriod) && !opts?.force) return summary.value
    const localPulse = () => {
      const built = buildLocalRepertoirePulse(nextPeriod)
      if (!built) return null
      summary.value = built.summary
      songs.value = built.songs
      period.value = nextPeriod
      cachedPeriod.value = nextPeriod
      scheduleOfflinePersist()
      return built.summary
    }
    if (isBrowserOffline()) {
      const local = (summary.value && cacheMatches(nextPeriod) ? summary.value : null) ?? localPulse()
      if (local) {
        useOfflineMode().markServingLocal()
        return local
      }
    }

    loadingSummary.value = true
    error.value = null
    try {
      const { from, today } = boundsFor(nextPeriod)
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase.rpc('repertoire_pulse_summary', {
        p_workspace_id: workspace.workspace.id,
        p_from: from,
        p_today: today,
      })
      if (qError) throw qError
      summary.value = mapPulseSummary(data as DbRepertoirePulseSummary)
      period.value = nextPeriod
      cachedPeriod.value = nextPeriod
      scheduleOfflinePersist()
      return summary.value
    } catch (e) {
      if (isNetworkFailure(e)) {
        const auth = useAuthStore()
        if (!summary.value && auth.user) await hydrateOfflineSnapshot(auth.user.id)
        const local = (summary.value && cacheMatches(nextPeriod) ? summary.value : null) ?? localPulse()
        if (local) {
          useOfflineMode().markServingLocal()
          error.value = null
          return local
        }
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить пульс репертуара'
      throw e
    } finally {
      loadingSummary.value = false
    }
  }

  async function fetchSongs(opts?: { force?: boolean; period?: RepertoirePeriodKey }) {
    const workspace = useWorkspaceStore()
    const nextPeriod = opts?.period ?? period.value
    if (!workspace.workspace) {
      songs.value = null
      return []
    }

    await ensureOfflineCache()
    if (songs.value && cacheMatches(nextPeriod) && !opts?.force) return songs.value
    const localPulseSongs = () => {
      const built = buildLocalRepertoirePulse(nextPeriod)
      if (!built) return null
      summary.value = built.summary
      songs.value = built.songs
      period.value = nextPeriod
      cachedPeriod.value = nextPeriod
      scheduleOfflinePersist()
      return built.songs
    }
    if (isBrowserOffline()) {
      const local = (songs.value && cacheMatches(nextPeriod) ? songs.value : null) ?? localPulseSongs()
      if (local) {
        useOfflineMode().markServingLocal()
        return local
      }
    }

    loadingSongs.value = true
    error.value = null
    try {
      const { from, today } = boundsFor(nextPeriod)
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase.rpc('repertoire_pulse_songs', {
        p_workspace_id: workspace.workspace.id,
        p_from: from,
        p_today: today,
      })
      if (qError) throw qError
      const rows = (data ?? []) as DbRepertoireSongStat[]
      songs.value = rows.map(mapSongStat)
      period.value = nextPeriod
      cachedPeriod.value = nextPeriod
      scheduleOfflinePersist()
      return songs.value
    } catch (e) {
      if (isNetworkFailure(e)) {
        const auth = useAuthStore()
        if (!songs.value && auth.user) await hydrateOfflineSnapshot(auth.user.id)
        const local = (songs.value && cacheMatches(nextPeriod) ? songs.value : null) ?? localPulseSongs()
        if (local) {
          useOfflineMode().markServingLocal()
          error.value = null
          return local
        }
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить статистику песен'
      throw e
    } finally {
      loadingSongs.value = false
    }
  }

  async function setPeriod(next: RepertoirePeriodKey) {
    if (period.value === next && cacheMatches(next) && summary.value && songs.value) {
      return
    }
    period.value = next
    await Promise.all([
      fetchSummary({ force: true, period: next }),
      fetchSongs({ force: true, period: next }),
    ])
  }

  function songDetailFromCache(songId: string): RepertoireSongDetail | null {
    const library = useOfflineLibraryState()
    if (!library.setlistsComplete.value) return null
    const today = localTodayKey()
    const song = useSongCache().peekSong(songId)
    const stat = songs.value?.find((item) => item.songId === songId)
    const performances = Object.values(useSetlistCache().setlistById.value)
      .filter((setlist) =>
        setlist.status === 'published'
        && setlist.serviceDate < today
        && setlist.items.some((item) => item.songId === songId || item.song.id === songId),
      )
      .map((setlist) => ({
        setlistId: setlist.id,
        setlistTitle: setlist.title,
        serviceDate: setlist.serviceDate,
      }))
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate))
    if (!song && !stat && !performances.length) return null

    const monthlyMap = new Map<string, number>()
    for (const play of performances) {
      const ym = play.serviceDate.slice(0, 7)
      monthlyMap.set(ym, (monthlyMap.get(ym) ?? 0) + 1)
    }
    const dates = performances.map((play) => play.serviceDate).sort()
    return {
      songId,
      title: song?.title ?? stat?.title ?? performances[0]?.setlistTitle ?? '',
      totalAll: performances.length,
      firstDate: dates[0] ?? null,
      lastDate: dates[dates.length - 1] ?? null,
      performances,
      monthly: [...monthlyMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([ym, count]) => ({ ym, c: count })),
    }
  }

  async function fetchSongDetail(songId: string): Promise<RepertoireSongDetail | null> {
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) return null

    loadingDetail.value = true
    try {
      await ensureOfflineCache()
      if (isBrowserOffline()) {
        const cached = songDetailFromCache(songId)
        if (cached) useOfflineMode().markServingLocal()
        return cached
      }
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase.rpc('repertoire_song_detail', {
        p_workspace_id: workspace.workspace.id,
        p_song_id: songId,
        p_today: localTodayKey(),
      })
      if (qError) throw qError
      if (!data) return null
      return mapSongDetail(data as DbRepertoireSongDetail)
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      const cached = songDetailFromCache(songId)
      if (cached) {
        useOfflineMode().markServingLocal()
        return cached
      }
      throw e
    } finally {
      loadingDetail.value = false
    }
  }

  async function refreshAll() {
    await Promise.all([
      fetchSummary({ force: true, period: period.value }),
      fetchSongs({ force: true, period: period.value }),
    ])
  }

  return {
    summary,
    songs,
    period,
    loadingSummary,
    loadingSongs,
    loadingDetail,
    error,
    fetchSummary,
    fetchSongs,
    setPeriod,
    fetchSongDetail,
    refreshAll,
    periodBounds: boundsFor,
  }
}
