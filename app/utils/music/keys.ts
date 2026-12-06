import { COMMON_KEYS, KEY_LETTERS, type KeyAccidental, type KeyLetter } from '~~/shared/types'

export const KEY_OPTIONS = COMMON_KEYS.map((value) => ({
  label: value,
  value,
}))

export type KeyParts = {
  letter: KeyLetter
  accidental: KeyAccidental
  minor: boolean
}

/** Chromatic scale for transposition (sharps preferred). */
export const CHROMATIC = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const

/** Flat-preferring chromatic (for KeyStepper when source key uses ♭). */
export const CHROMATIC_FLAT = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const

const ENHARMONIC: Record<string, string> = {
  Db: 'C#',
  Eb: 'D#',
  Fb: 'E',
  Gb: 'F#',
  Ab: 'G#',
  Bb: 'A#',
  Cb: 'B',
  'E#': 'F',
  'B#': 'C',
}

function asciiRoot(root: string): string {
  return root.replace(/♯/g, '#').replace(/♭/g, 'b')
}

export function normalizeRoot(root: string): string {
  const cleaned = asciiRoot(root.trim())
  if (!cleaned) return 'C'
  const base = cleaned[0]!.toUpperCase() + cleaned.slice(1)
  return ENHARMONIC[base] ?? base
}

export function parseKey(key: string): { root: string; minor: boolean } {
  const trimmed = asciiRoot(key.trim())
  const minor = /m$/i.test(trimmed) && !/^maj/i.test(trimmed.slice(-3))
  const rootPart = minor ? trimmed.replace(/m$/i, '') : trimmed
  return { root: normalizeRoot(rootPart), minor }
}

export function parseKeyParts(key: string): KeyParts {
  const trimmed = asciiRoot(key.trim())
  const minor = /m$/i.test(trimmed) && !/^maj/i.test(trimmed.slice(-3))
  const rootPart = minor ? trimmed.replace(/m$/i, '') : trimmed
  if (!rootPart) return { letter: 'C', accidental: '', minor }

  const letterRaw = rootPart[0]!.toUpperCase()
  const letter = (KEY_LETTERS as readonly string[]).includes(letterRaw)
    ? (letterRaw as KeyLetter)
    : 'C'
  const rest = rootPart.slice(1)
  let accidental: KeyAccidental = ''
  if (rest.startsWith('#')) accidental = '#'
  else if (rest.startsWith('b')) accidental = 'b'

  return { letter, accidental, minor }
}

export function composeKey(parts: KeyParts): string {
  const root = `${parts.letter}${parts.accidental}`
  return parts.minor ? `${root}m` : root
}

/** UI label: F# → F♯, Db → D♭. Leaves plain letters (Bm) untouched. */
export function formatKeyDisplay(key: string): string {
  return key.replace(/([A-Ga-g])#/g, '$1♯').replace(/([A-Ga-g])b/g, '$1♭')
}

export function formatKey(root: string, minor: boolean): string {
  return minor ? `${root}m` : root
}

export function semitoneIndex(root: string): number {
  const n = normalizeRoot(root)
  const idx = CHROMATIC.indexOf(n as (typeof CHROMATIC)[number])
  return idx >= 0 ? idx : 0
}

export function keysEqualPitch(a: string, b: string): boolean {
  const from = parseKey(a)
  const to = parseKey(b)
  return from.minor === to.minor && semitoneIndex(from.root) === semitoneIndex(to.root)
}

export function shiftRoot(root: string, semitones: number, preferFlats = false): string {
  const idx = semitoneIndex(root)
  const next = (idx + semitones + 120) % 12
  return preferFlats ? CHROMATIC_FLAT[next]! : CHROMATIC[next]!
}

export function keyDistance(fromKey: string, toKey: string): number {
  const from = parseKey(fromKey)
  const to = parseKey(toKey)
  return (semitoneIndex(to.root) - semitoneIndex(from.root) + 12) % 12
}

/**
 * Параллельная (относительная) тональность: C ↔ Am, Bb ↔ Gm.
 * Мажор → минор −3 полутона; минор → мажор +3.
 */
export function relativeKey(key: string): string {
  const parts = parseKeyParts(key)
  const root = `${parts.letter}${parts.accidental}`
  const preferFlats = parts.accidental === 'b'
  if (parts.minor) {
    return formatKey(shiftRoot(root, 3, preferFlats), false)
  }
  return formatKey(shiftRoot(root, -3, preferFlats), true)
}

/** Пара мажор↔параллельный минор (или наоборот) — аккорды не транспонируем. */
export function isRelativeMajorMinorPair(a: string, b: string): boolean {
  const from = parseKey(a)
  const to = parseKey(b)
  if (from.minor === to.minor) return false
  return keysEqualPitch(relativeKey(a), b)
}

/**
 * Transpose a key label.
 * Preserves flat spelling when the source uses `b`; otherwise prefers sharps.
 * Pass `forceSharps: true` for DB sounding_key / filters.
 */
export function transposeKeyLabel(
  key: string,
  semitones: number,
  opts?: { forceSharps?: boolean },
): string {
  const parts = parseKeyParts(key)
  const preferFlats = !opts?.forceSharps && parts.accidental === 'b'
  const root = `${parts.letter}${parts.accidental}`
  return formatKey(shiftRoot(root, semitones, preferFlats), parts.minor)
}
