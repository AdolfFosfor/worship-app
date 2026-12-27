import { localeTag } from '~~/shared/i18n/locales'

const DAY_MS = 86_400_000

/** Local calendar Y-M-D for a Date. */
export function localDayKey(value: Date = new Date()): string {
  const y = value.getFullYear()
  const m = String(value.getMonth() + 1).padStart(2, '0')
  const d = String(value.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Сегодняшняя календарная дата устройства (`YYYY-MM-DD`), не UTC. */
export function localTodayKey(now = new Date()): string {
  return localDayKey(now)
}

/** Полдень локального дня — без сдвигов из-за часового пояса. */
export function parseIsoDay(iso: string): Date {
  return new Date(`${iso}T12:00:00`)
}

export function shiftIsoDay(iso: string, delta: number): string {
  const date = parseIsoDay(iso)
  date.setDate(date.getDate() + delta)
  return localDayKey(date)
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const diff = parseIsoDay(toIso).getTime() - parseIsoDay(fromIso).getTime()
  return Number.isNaN(diff) ? 0 : Math.max(0, Math.round(diff / DAY_MS))
}

/** Разница календарных дней: 0 = сегодня, 1 = завтра, 2 = послезавтра. */
export function daysFromLocalToday(isoDate: string, now = new Date()): number | null {
  const target = parseIsoDay(isoDate).getTime()
  if (Number.isNaN(target)) return null
  return Math.round((target - parseIsoDay(localDayKey(now)).getTime()) / DAY_MS)
}

const DATE_FORMATS = {
  short: { weekday: 'short', day: 'numeric', month: 'short' },
  long: { weekday: 'long', day: 'numeric', month: 'long' },
  dayMonth: { day: 'numeric', month: 'short' },
  monthYear: { month: 'long', year: 'numeric' },
  monthShort: { month: 'short' },
  weekday: { weekday: 'short' },
  day: { day: 'numeric' },
} satisfies Record<string, Intl.DateTimeFormatOptions>

type DateFormat = keyof typeof DATE_FORMATS

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(locale: string | undefined, format: DateFormat) {
  const tag = localeTag(locale)
  const key = `${tag}:${format}`
  let cached = formatters.get(key)
  if (!cached) {
    cached = new Intl.DateTimeFormat(tag, DATE_FORMATS[format])
    formatters.set(key, cached)
  }
  return cached
}

export function formatIsoDate(iso: string, locale: string | undefined, format: DateFormat): string {
  const date = parseIsoDay(iso)
  if (Number.isNaN(date.getTime())) return iso
  return formatter(locale, format).format(date)
}

/** Short pill for setlist service dates; marks today explicitly. */
export function formatServiceDatePill(
  iso: string,
  opts?: {
    locale?: string
    todayPrefix?: (date: string) => string
    /** Всегда weekday + date (когда «сегодня» показывают отдельным relative-label). */
    preferWeekday?: boolean
  },
): string {
  if (!opts?.preferWeekday && iso === localTodayKey()) {
    const dayMonth = formatIsoDate(iso, opts?.locale, 'dayMonth')
    return opts?.todayPrefix?.(dayMonth) ?? `Today, ${dayMonth}`
  }
  return formatIsoDate(iso, opts?.locale, 'short')
}

/** Заголовок месяца для группировки списков: «Ноябрь 2026». */
function formatMonthYearHeading(iso: string, locale?: string): string {
  const raw = formatIsoDate(`${iso.slice(0, 7)}-01`, locale, 'monthYear')
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

/** Компактная дата в списке: день недели + число. */
export function formatListDayParts(
  iso: string,
  locale?: string,
): { weekday: string; day: string } {
  const date = parseIsoDay(iso)
  if (Number.isNaN(date.getTime())) return { weekday: '', day: iso.slice(8, 10) }
  return {
    weekday: formatter(locale, 'weekday').format(date).replace(/\.$/, ''),
    day: formatter(locale, 'day').format(date),
  }
}

export function monthKeyFromIso(iso: string): string {
  return iso.slice(0, 7)
}

export interface MonthGroup<T> {
  key: string
  label: string
  items: T[]
}

/** Группировка по месяцам serviceDate в порядке появления. */
export function groupByMonth<T extends { serviceDate: string }>(
  items: T[],
  locale?: string,
): MonthGroup<T>[] {
  const groups = new Map<string, MonthGroup<T>>()
  for (const item of items) {
    const key = monthKeyFromIso(item.serviceDate)
    let group = groups.get(key)
    if (!group) {
      group = { key, label: formatMonthYearHeading(item.serviceDate, locale), items: [] }
      groups.set(key, group)
    }
    group.items.push(item)
  }
  return [...groups.values()]
}
