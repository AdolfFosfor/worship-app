/** Каталог библиотеки песен: типы, темы, темп из BPM, активность. */

export const SONG_TYPES = ['worship', 'praise', 'thanksgiving', 'prayer'] as const
export type SongType = (typeof SONG_TYPES)[number]

export const SONG_THEMES = [
  'gods_love',
  'faith',
  'grace',
  'cross',
  'resurrection',
  'salvation',
  'faithfulness',
] as const
type SongThemeId = (typeof SONG_THEMES)[number]

export const SONG_TEMPOS = ['slow', 'medium', 'fast'] as const
export type SongTempo = (typeof SONG_TEMPOS)[number]

export const SONG_ACTIVITIES = ['frequent', 'new', 'stale'] as const
export type SongActivity = (typeof SONG_ACTIVITIES)[number]

export const SONG_METERS = ['4/4', '3/4', '6/8', '2/4', '12/8'] as const

/** Пороги темпа по уже сохранённому BPM. Песня без BPM ни в одну группу не входит. */
export const TEMPO_BPM: Record<SongTempo, { min: number; max: number }> = {
  slow: { min: 30, max: 79 },
  medium: { min: 80, max: 119 },
  fast: { min: 120, max: 300 },
}

const SONG_ARTIST_MAX = 120
export const SONG_TAG_MAX = 40
const SONG_TAG_LIMIT = 12

const TIME_SIGNATURE = /^[1-9]\d?\/[1-9]\d?$/

/**
 * Маска ввода размера: только цифры, авто `/`, до 2 цифр в числителе и знаменателе
 * (как в `TIME_SIGNATURE`: 1–99 / 1–99). `12…` → двузначный числитель, иначе `/` после 1-й цифры.
 * Хвостовой `/` держим только пока он ещё есть во вводе — Backspace со `12/8` → `12/` → `12`.
 */
export function maskTimeSignatureInput(raw: string): string {
  const trimmed = raw.trim()
  const hadSlash = trimmed.includes('/')
  const digits: string[] = []
  for (const ch of trimmed) {
    if (!/\d/.test(ch)) continue
    if (digits.length === 0 && ch === '0') continue
    digits.push(ch)
    if (digits.length >= 4) break
  }
  if (!digits.length) return ''

  const first = digits[0]!
  let numerator: string
  let rest: string[]
  if (digits.length >= 2 && first === '1') {
    numerator = `${first}${digits[1]}`
    rest = digits.slice(2)
  } else {
    numerator = first
    rest = digits.slice(1)
  }

  let denominator = ''
  for (const digit of rest) {
    if (!denominator && digit === '0') continue
    denominator += digit
    if (denominator.length >= 2) break
  }

  if (denominator) return `${numerator}/${denominator}`
  // Нет знаменателя: `/` только если пользователь его ещё не стёр
  return hadSlash ? `${numerator}/` : numerator
}

export interface SongLibraryFilters {
  types: string[]
  themes: string[]
  tempos: SongTempo[]
  keys: string[]
  timeSignatures: string[]
  activity: SongActivity[]
}

export function emptySongLibraryFilters(): SongLibraryFilters {
  return {
    types: [],
    themes: [],
    tempos: [],
    keys: [],
    timeSignatures: [],
    activity: [],
  }
}

export function isSongType(value: string): value is SongType {
  return (SONG_TYPES as readonly string[]).includes(value)
}

export function isSongThemeId(value: string): value is SongThemeId {
  return (SONG_THEMES as readonly string[]).includes(value)
}

export function sameSongTag(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0
}

export function normalizeArtist(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) return null
  return trimmed.slice(0, SONG_ARTIST_MAX)
}

export function normalizeSongTags(value: readonly string[] | null | undefined): string[] {
  const out: string[] = []
  for (const item of value ?? []) {
    const tag = item.trim()
    if (!tag || tag.length > SONG_TAG_MAX) continue
    if (out.some((existing) => sameSongTag(existing, tag))) continue
    out.push(tag)
    if (out.length >= SONG_TAG_LIMIT) break
  }
  return out
}

export function normalizeTimeSignature(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  return TIME_SIGNATURE.test(trimmed) ? trimmed : null
}

export function normalizeLibraryFilters(
  filters: Partial<SongLibraryFilters> | null | undefined,
): SongLibraryFilters {
  const keys = [...new Set((filters?.keys ?? []).map((key) => key.trim()).filter(Boolean))]
  const timeSignatures = [
    ...new Set(
      (filters?.timeSignatures ?? [])
        .map(normalizeTimeSignature)
        .filter((signature): signature is string => Boolean(signature)),
    ),
  ]
  return {
    types: normalizeSongTags(filters?.types),
    themes: normalizeSongTags(filters?.themes),
    tempos: SONG_TEMPOS.filter((tempo) => filters?.tempos?.includes(tempo)),
    keys,
    timeSignatures,
    activity: SONG_ACTIVITIES.filter((kind) => filters?.activity?.includes(kind)),
  }
}

export function libraryFiltersCount(filters: SongLibraryFilters): number {
  return Object.values(filters).reduce((sum, list: string[]) => sum + list.length, 0)
}

export function libraryFiltersActive(filters: SongLibraryFilters): boolean {
  return libraryFiltersCount(filters) > 0
}
