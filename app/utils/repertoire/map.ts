import type { RepertoireStaleTier } from '~~/shared/repertoire/thresholds'
import type {
  DbRepertoirePulseSummary,
  DbRepertoireSongDetail,
  DbRepertoireSongStat,
  RepertoirePulseSummary,
  RepertoireSongDetail,
  RepertoireSongStat,
} from '~~/shared/types'

function mapStaleTier(raw: string | null | undefined): RepertoireStaleTier | null {
  if (raw === 'cooling' || raw === 'stale' || raw === 'dormant') return raw
  return null
}

export function mapPulseSummary(raw: DbRepertoirePulseSummary): RepertoirePulseSummary {
  return {
    executionCount: raw.execution_count ?? 0,
    uniqueSongs: raw.unique_songs ?? 0,
    newSongs: raw.new_songs ?? 0,
    staleCount: raw.stale_count ?? 0,
    frequentHint: (raw.frequent_hint ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      total: row.total,
    })),
  }
}

export function mapSongStat(raw: DbRepertoireSongStat): RepertoireSongStat {
  return {
    songId: raw.song_id,
    title: raw.title,
    executionCount: raw.execution_count ?? 0,
    totalAll: raw.total_all ?? 0,
    firstDate: raw.first_date,
    lastDate: raw.last_date,
    isNewInPeriod: Boolean(raw.is_new_in_period),
    staleTier: mapStaleTier(raw.stale_tier),
  }
}

export function mapSongDetail(raw: DbRepertoireSongDetail): RepertoireSongDetail {
  return {
    songId: raw.song_id,
    title: raw.title,
    totalAll: raw.total_all ?? 0,
    firstDate: raw.first_date,
    lastDate: raw.last_date,
    performances: (raw.performances ?? []).map((row) => ({
      setlistId: row.setlist_id,
      setlistTitle: row.setlist_title,
      serviceDate: row.service_date,
    })),
    monthly: (raw.monthly ?? []).map((row) => ({ ym: row.ym, c: row.c })),
  }
}
