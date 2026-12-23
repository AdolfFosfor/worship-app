import type {
  RepertoirePulseSummary,
  RepertoireSongHint,
  RepertoireSongStat,
  RepertoireStaleTier,
} from '~~/shared/types'
import { REPERTOIRE_THRESHOLDS, type RepertoirePeriodKey } from '~~/shared/repertoire/thresholds'
import { localTodayKey } from '~/utils/dates'
import { lookbackFrom } from '~/utils/repertoire/calendar'
import { periodFromKey } from '~/utils/repertoire/period'
import { useOfflineLibraryState } from '~/composables/useOfflineMode'
import { useSetlistCache, useSongCache } from '~/composables/useWorshipCache'

interface LocalPlay {
  setlistId: string
  serviceDate: string
  songId: string
  title: string
}

function staleTier(totalAll: number, firstDate: string, lastDate: string, today: string): RepertoireStaleTier | null {
  if (totalAll < REPERTOIRE_THRESHOLDS.minPerformancesForStale) return null
  if (firstDate >= lookbackFrom(today, REPERTOIRE_THRESHOLDS.windowDays.medium)) return null
  if (lastDate <= lookbackFrom(today, REPERTOIRE_THRESHOLDS.staleTiers.dormant)) return 'dormant'
  if (lastDate <= lookbackFrom(today, REPERTOIRE_THRESHOLDS.staleTiers.stale)) return 'stale'
  if (lastDate <= lookbackFrom(today, REPERTOIRE_THRESHOLDS.staleTiers.cooling)) return 'cooling'
  return null
}

function collectPlays(): LocalPlay[] | null {
  const library = useOfflineLibraryState()
  if (!library.setlistsComplete.value) return null
  const songs = useSongCache()
  const plays: LocalPlay[] = []
  const seen = new Set<string>()
  for (const setlist of Object.values(useSetlistCache().setlistById.value)) {
    if (setlist.status !== 'published') continue
    for (const item of setlist.items) {
      const songId = item.songId || item.song.id
      const key = `${setlist.id}:${songId}`
      if (seen.has(key)) continue
      seen.add(key)
      plays.push({
        setlistId: setlist.id,
        serviceDate: setlist.serviceDate,
        songId,
        title: songs.peekSong(songId)?.title || item.song.title,
      })
    }
  }
  return plays
}

/** Пульс из уже скачанных сет-листов — без RPC, когда сети нет. */
export function buildLocalRepertoirePulse(period: RepertoirePeriodKey): {
  summary: RepertoirePulseSummary
  songs: RepertoireSongStat[]
} | null {
  const plays = collectPlays()
  if (!plays) return null

  const today = localTodayKey()
  const { from } = periodFromKey(period, today)
  const past = plays.filter((play) => play.serviceDate < today)
  const lifetime = new Map<string, { title: string; dates: string[] }>()
  for (const play of past) {
    const current = lifetime.get(play.songId) ?? { title: play.title, dates: [] }
    current.dates.push(play.serviceDate)
    if (play.title) current.title = play.title
    lifetime.set(play.songId, current)
  }

  const songs: RepertoireSongStat[] = []
  for (const [songId, row] of lifetime) {
    const dates = [...row.dates].sort()
    const firstDate = dates[0]!
    const lastDate = dates[dates.length - 1]!
    const periodDates = dates.filter((date) => date >= from)
    const activityMap = new Map<string, number>()
    for (const date of periodDates) activityMap.set(date, (activityMap.get(date) ?? 0) + 1)
    songs.push({
      songId,
      title: row.title,
      executionCount: periodDates.length,
      count30: periodDates.filter((date) => date >= lookbackFrom(today, 30)).length,
      count90: periodDates.filter((date) => date >= lookbackFrom(today, 90)).length,
      count365: periodDates.filter((date) => date >= lookbackFrom(today, 365)).length,
      totalAll: dates.length,
      firstDate,
      lastDate,
      isNewInPeriod: firstDate >= from && firstDate < today,
      staleTier: staleTier(dates.length, firstDate, lastDate, today),
      activity: [...activityMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([d, c]) => ({ d, c })),
    })
  }
  songs.sort((a, b) => b.executionCount - a.executionCount || a.title.localeCompare(b.title, 'ru'))

  const periodPlays = past.filter((play) => play.serviceDate >= from)
  const staleSongs = songs
    .filter((song) => song.staleTier)
    .sort((a, b) => a.lastDate.localeCompare(b.lastDate))
  const frequent = songs.filter((song) => song.executionCount > 0)

  const hint = (song: RepertoireSongStat, total: number): RepertoireSongHint => ({
    id: song.songId,
    title: song.title,
    lastDate: song.lastDate,
    total,
    firstDate: song.firstDate,
    staleTier: song.staleTier,
  })

  return {
    summary: {
      executionCount: periodPlays.length,
      uniqueSongs: new Set(periodPlays.map((play) => play.songId)).size,
      newSongs: songs.filter((song) => song.isNewInPeriod).length,
      staleCount: staleSongs.length,
      from,
      to: lookbackFrom(today, 1),
      staleHint: staleSongs.slice(0, 5).map((song) => hint(song, song.totalAll)),
      frequentHint: frequent.slice(0, 5).map((song) => hint(song, song.executionCount)),
    },
    songs,
  }
}
