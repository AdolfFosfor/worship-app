import type { RepertoirePeriodKey } from '~~/shared/repertoire/thresholds'
import type { RepertoireMonthlyBucket } from '~~/shared/types'
import { localDayKey, localTodayKey, monthKeyFromIso } from '~/utils/dates'

/** Мягкий потолок шкалы: 1 исполнение не растягивается на всю высоту. */
const MONTHLY_SCALE_FLOOR = 4

/** Сколько месяцев в серии, включая текущий. */
const PERIOD_MONTHS: Record<Exclude<RepertoirePeriodKey, 'all'>, number> = {
  '3m': 3,
  '6m': 6,
  // 12 полных + текущий
  '12m': 13,
}

export function addMonthsYm(ym: string, delta: number): string {
  const [year, month] = ym.split('-').map(Number)
  return monthKeyFromIso(localDayKey(new Date(year!, month! - 1 + delta, 1)))
}

export function monthsInclusive(fromYm: string, toYm: string): string[] {
  if (!fromYm || !toYm || fromYm > toYm) return []
  const out: string[] = []
  let cursor = fromYm
  while (cursor <= toYm) {
    out.push(cursor)
    cursor = addMonthsYm(cursor, 1)
    if (out.length > 600) break
  }
  return out
}

/**
 * Полный непрерывный ряд месяцев с нулями на пропуски.
 * Sparse-агрегация с бэка (только месяцы с исполнениями) дополняется на клиенте.
 */
export function fillMonthlyHistory(
  sparse: RepertoireMonthlyBucket[],
  period: RepertoirePeriodKey,
  opts?: { today?: string; firstDate?: string | null },
): RepertoireMonthlyBucket[] {
  const counts = new Map(sparse.map((row) => [row.ym, row.c]))
  const toYm = monthKeyFromIso(opts?.today ?? localTodayKey())
  let fromYm = toYm
  if (period !== 'all') {
    fromYm = addMonthsYm(toYm, 1 - PERIOD_MONTHS[period])
  } else {
    if (opts?.firstDate) fromYm = monthKeyFromIso(opts.firstDate)
    for (const ym of counts.keys()) {
      if (ym < fromYm) fromYm = ym
    }
  }
  return monthsInclusive(fromYm, toYm).map((ym) => ({
    ym,
    c: counts.get(ym) ?? 0,
  }))
}

export function monthlySeriesMax(series: RepertoireMonthlyBucket[]): number {
  let max = 0
  for (const row of series) max = Math.max(max, row.c)
  return max
}

/** Высота относительно visualMax; нули → 0 (без искусственного минимума). */
export function monthlyBarHeightPct(count: number, dataMax: number): number {
  if (count <= 0) return 0
  const visualMax = Math.max(dataMax, MONTHLY_SCALE_FLOOR)
  return Math.round((count / visualMax) * 100)
}
