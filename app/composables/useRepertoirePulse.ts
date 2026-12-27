import type { Ref } from 'vue'
import {
  REPERTOIRE_THRESHOLDS,
  type RepertoirePeriodKey,
} from '~~/shared/repertoire/thresholds'
import type {
  DbRepertoirePulseSummary,
  DbRepertoireSongDetail,
  DbRepertoireSongStat,
  RepertoireSongDetail,
} from '~~/shared/types'
import { appT, errorMessage } from '~/utils/errors'
import { periodFromKey } from '~/utils/repertoire/period'
import { mapPulseSummary, mapSongDetail, mapSongStat } from '~/utils/repertoire/map'
import { localTodayKey, monthKeyFromIso } from '~/utils/dates'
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

type FetchOptions = { force?: boolean; period?: RepertoirePeriodKey }

export function useRepertoirePulse() {
  const { pulseSummary: summary, pulseSongs: songs, pulsePeriod: cachedPeriod, setlistsComplete } = useOfflineLibraryState()
  const period = useState<RepertoirePeriodKey>(
    'repertoire-pulse-period-ui',
    () => REPERTOIRE_THRESHOLDS.defaultPeriod,
  )
  const loadingSummary = ref(false)
  const loadingSongs = ref(false)
  const loadingDetail = ref(false)
  const error = ref<string | null>(null)

  function markCached(next: RepertoirePeriodKey) {
    period.value = next
    cachedPeriod.value = next
    scheduleOfflinePersist()
  }

  async function fetchPulse<T>(
    target: Ref<T | null>,
    loading: Ref<boolean>,
    rpc: 'repertoire_pulse_summary' | 'repertoire_pulse_songs',
    map: (data: unknown) => T,
    opts?: FetchOptions,
  ): Promise<T | null> {
    const workspace = useWorkspaceStore().workspace
    const nextPeriod = opts?.period ?? period.value
    if (!workspace) {
      target.value = null
      return null
    }

    const cached = () => (target.value && cachedPeriod.value === nextPeriod ? target.value : null)
    const local = () => {
      const hit = cached()
      if (hit) return hit
      const built = buildLocalRepertoirePulse(nextPeriod)
      if (!built) return null
      summary.value = built.summary
      songs.value = built.songs
      markCached(nextPeriod)
      return target.value
    }
    const serveLocal = () => {
      const value = local()
      if (value) useOfflineMode().markServingLocal()
      return value
    }

    await ensureOfflineCache()
    if (!opts?.force && cached()) return target.value
    if (isBrowserOffline()) {
      const value = serveLocal()
      if (value) return value
    }

    loading.value = true
    error.value = null
    try {
      const { from, today } = periodFromKey(nextPeriod)
      const { data, error: qError } = await getSupabaseBrowserClient().rpc(rpc, {
        p_workspace_id: workspace.id,
        p_from: from,
        p_today: today,
      })
      if (qError) throw qError
      target.value = map(data)
      markCached(nextPeriod)
      return target.value
    } catch (e) {
      if (isNetworkFailure(e)) {
        const user = useAuthStore().user
        if (!target.value && user) await hydrateOfflineSnapshot(user.id)
        const value = serveLocal()
        if (value) return value
      }
      error.value = errorMessage(e, appT('common.loadFailed'))
      throw e
    } finally {
      loading.value = false
    }
  }

  function fetchSummary(opts?: FetchOptions) {
    return fetchPulse(
      summary,
      loadingSummary,
      'repertoire_pulse_summary',
      (data) => mapPulseSummary(data as DbRepertoirePulseSummary),
      opts,
    )
  }

  async function refreshAll(next: RepertoirePeriodKey = period.value) {
    await Promise.all([
      fetchSummary({ force: true, period: next }),
      fetchPulse(
        songs,
        loadingSongs,
        'repertoire_pulse_songs',
        (data) => ((data ?? []) as DbRepertoireSongStat[]).map(mapSongStat),
        { force: true, period: next },
      ),
    ])
  }

  async function setPeriod(next: RepertoirePeriodKey) {
    if (period.value === next && cachedPeriod.value === next && summary.value && songs.value) {
      return
    }
    period.value = next
    await refreshAll(next)
  }

  function songDetailFromCache(songId: string): RepertoireSongDetail | null {
    if (!setlistsComplete.value) return null
    const today = localTodayKey()
    const song = useSongCache().peekSong(songId)
    const stat = songs.value?.find((item) => item.songId === songId)
    const performances = Object.values(useSetlistCache().setlistById.value)
      .filter((setlist) =>
        setlist.status === 'published'
        && setlist.serviceDate < today
        && setlist.items.some((item) => item.songId === songId),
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
      const ym = monthKeyFromIso(play.serviceDate)
      monthlyMap.set(ym, (monthlyMap.get(ym) ?? 0) + 1)
    }
    return {
      songId,
      title: song?.title ?? stat?.title ?? performances[0]?.setlistTitle ?? '',
      totalAll: performances.length,
      firstDate: performances.at(-1)?.serviceDate ?? null,
      lastDate: performances[0]?.serviceDate ?? null,
      performances,
      monthly: [...monthlyMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([ym, c]) => ({ ym, c })),
    }
  }

  async function fetchSongDetail(songId: string): Promise<RepertoireSongDetail | null> {
    const workspace = useWorkspaceStore().workspace
    if (!workspace) return null

    const serveLocal = () => {
      const cached = songDetailFromCache(songId)
      if (cached) useOfflineMode().markServingLocal()
      return cached
    }

    loadingDetail.value = true
    try {
      await ensureOfflineCache()
      if (isBrowserOffline()) return serveLocal()
      const { data, error: qError } = await getSupabaseBrowserClient().rpc('repertoire_song_detail', {
        p_workspace_id: workspace.id,
        p_song_id: songId,
        p_today: localTodayKey(),
      })
      if (qError) throw qError
      return data ? mapSongDetail(data as DbRepertoireSongDetail) : null
    } catch (e) {
      const cached = isNetworkFailure(e) ? serveLocal() : null
      if (cached) return cached
      throw e
    } finally {
      loadingDetail.value = false
    }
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
    refreshAll,
    setPeriod,
    fetchSongDetail,
  }
}
