import {
  REPERTOIRE_THRESHOLDS,
  type RepertoireStaleTier,
} from '~~/shared/repertoire/thresholds'
import type { RepertoireSongStat } from '~~/shared/types'
import { daysBetweenIso, localTodayKey } from '~/utils/dates'

type StaleInput = Pick<RepertoireSongStat, 'totalAll' | 'firstDate' | 'lastDate'> & {
  staleTier?: RepertoireStaleTier | null
}

/**
 * Stale-tier по спеке:
 * - totalAll ≥ 2
 * - first_date старше 90 дней
 * - last_date: dormant ≥180 / stale ≥90 / cooling ≥60
 */
export function staleTierOf(song: StaleInput, today = localTodayKey()): RepertoireStaleTier | null {
  if (song.staleTier) return song.staleTier

  const { minPerformancesForStale, minAgeDaysForStale, staleTiers } = REPERTOIRE_THRESHOLDS
  if (song.totalAll < minPerformancesForStale) return null
  if (daysBetweenIso(song.firstDate, today) < minAgeDaysForStale) return null

  const since = daysBetweenIso(song.lastDate, today)
  if (since >= staleTiers.dormant) return 'dormant'
  if (since >= staleTiers.stale) return 'stale'
  if (since >= staleTiers.cooling) return 'cooling'
  return null
}

export function isStaleSong(song: StaleInput, today = localTodayKey()): boolean {
  return staleTierOf(song, today) != null
}

/** Человекочитаемый интервал «N дн./мес. назад». */
export function formatSinceLast(
  lastDate: string,
  t: (key: string, params?: Record<string, string | number>) => string,
  today = localTodayKey(),
): string {
  const days = daysBetweenIso(lastDate, today)
  if (days <= 0) return t('repertoire.sinceToday')
  if (days < 30) return t('repertoire.sinceDays', { count: days })
  const months = Math.max(1, Math.round(days / 30))
  if (months < 12) return t('repertoire.sinceMonths', { count: months })
  const years = Math.max(1, Math.round(days / 365))
  return t('repertoire.sinceYears', { count: years })
}
