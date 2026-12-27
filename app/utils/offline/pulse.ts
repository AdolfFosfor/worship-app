import type { RepertoirePulseSummary, RepertoireSongStat } from '~~/shared/types'
import type { RepertoirePeriodKey } from '~~/shared/repertoire/thresholds'
import { localTodayKey } from '~/utils/dates'
import { periodFromKey } from '~/utils/repertoire/period'
import { staleTierOf } from '~/utils/repertoire/status'
import { useOfflineLibraryState } from '~/composables/useOfflineMode'
import { useSetlistCache, useSongCache } from '~/composables/useWorshipCache'

interface LocalPlay {
  serviceDate: string
  songId: string
  title: string
}

function collectPlays(): LocalPlay[] | null {
  if (!useOfflineLibraryState().setlistsComplete.value) return null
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
    const dates = row.dates.sort()
    const firstDate = dates[0]!
    const lastDate = dates[dates.length - 1]!
    songs.push({
      songId,
      title: row.title,
      executionCount: dates.filter((date) => date >= from).length,
      totalAll: dates.length,
      firstDate,
      lastDate,
      isNewInPeriod: firstDate >= from && firstDate < today,
      staleTier: staleTierOf({ totalAll: dates.length, firstDate, lastDate }, today),
    })
  }
  songs.sort((a, b) => b.executionCount - a.executionCount || a.title.localeCompare(b.title, 'ru'))

  const periodPlays = past.filter((play) => play.serviceDate >= from)

  return {
    summary: {
      executionCount: periodPlays.length,
      uniqueSongs: new Set(periodPlays.map((play) => play.songId)).size,
      newSongs: songs.filter((song) => song.isNewInPeriod).length,
      staleCount: songs.filter((song) => song.staleTier).length,
      frequentHint: songs
        .filter((song) => song.executionCount > 0)
        .slice(0, 5)
        .map((song) => ({ id: song.songId, title: song.title, total: song.executionCount })),
    },
    songs,
  }
}
