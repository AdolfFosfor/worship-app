import { parseKey, relativeKey, shiftRoot, semitoneIndex } from './keys'

/**
 * C major → transpose.
 * Сначала ходовые (I V vi IV …), потом 7/sus/bVII/vii°.
 */
const C_MAJOR_QUICK = [
  'C',
  'G',
  'Am',
  'F',
  'Dm',
  'Em',
  'G7',
  'Cmaj7',
  'Dm7',
  'Am7',
  'Fmaj7',
  'Gsus4',
  'Bb',
  'Bdim',
  'C7',
  'Em7',
] as const

/**
 * A minor → transpose.
 * Сначала ходовые, потом гармонический V и расширения.
 */
const A_MINOR_QUICK = [
  'Am',
  'E',
  'F',
  'C',
  'Dm',
  'G',
  'E7',
  'Am7',
  'Dm7',
  'Cmaj7',
  'Fmaj7',
  'Esus4',
  'G7',
  'Bdim',
  'Em',
  'Amadd9',
] as const

const FLAT_MAJOR_ROOTS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'])

function keyPrefersFlats(key: string): boolean {
  const { root, minor } = parseKey(key || 'C')
  const majorRoot = minor ? parseKey(relativeKey(key || 'Am')).root : root
  return FLAT_MAJOR_ROOTS.has(majorRoot) || majorRoot.includes('b')
}

const CHORD_ROOT =
  /^([A-G](?:#|b)?)((?:maj|min|dim|aug|sus|add|m|M|°|ø)?\d*(?:sus\d+|add\d+|maj\d+|m\d+|dim|aug)?)?(?:\/([A-G](?:#|b)?))?$/

function transposeSymbol(symbol: string, semitones: number, preferFlats: boolean): string {
  if (!semitones) return symbol
  const m = symbol.match(CHORD_ROOT)
  if (!m) return symbol
  const root = m[1]!
  const quality = m[2] ?? ''
  const bass = m[3]
  const next = `${shiftRoot(root, semitones, preferFlats)}${quality}`
  return bass ? `${next}/${shiftRoot(bass, semitones, preferFlats)}` : next
}

/**
 * Быстрые аккорды тональности (~16), приоритет: ходовые → расширения.
 */
export function diatonicQuickChords(key: string): string[] {
  const raw = (key || 'C').trim() || 'C'
  const { root, minor } = parseKey(raw)
  const preferFlats = keyPrefersFlats(raw)
  const template = minor ? A_MINOR_QUICK : C_MAJOR_QUICK
  const fromRoot = minor ? 'A' : 'C'
  const semitones = (semitoneIndex(root) - semitoneIndex(fromRoot) + 12) % 12
  return template.map((sym) => transposeSymbol(sym, semitones, preferFlats))
}
