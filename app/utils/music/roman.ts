import { parseKey, semitoneIndex } from './keys'

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'] as const

type DegreeSpell = { degree: 1 | 2 | 3 | 4 | 5 | 6 | 7; accidental: '' | '♭' | '♯' }

/** Мажор: хроматика → ступень. ♭II, ♭III, ♯IV, ♭VI, ♭VII — привычные заимствования. */
const MAJOR_SPELL: Record<number, DegreeSpell> = {
  0: { degree: 1, accidental: '' },
  1: { degree: 2, accidental: '♭' },
  2: { degree: 2, accidental: '' },
  3: { degree: 3, accidental: '♭' },
  4: { degree: 3, accidental: '' },
  5: { degree: 4, accidental: '' },
  6: { degree: 4, accidental: '♯' },
  7: { degree: 5, accidental: '' },
  8: { degree: 6, accidental: '♭' },
  9: { degree: 6, accidental: '' },
  10: { degree: 7, accidental: '♭' },
  11: { degree: 7, accidental: '' },
}

/** Минор от своей тоники: III, VI, VII — диатонические мажоры натурального минора. */
const MINOR_SPELL: Record<number, DegreeSpell> = {
  0: { degree: 1, accidental: '' },
  1: { degree: 2, accidental: '♭' },
  2: { degree: 2, accidental: '' },
  3: { degree: 3, accidental: '' },
  4: { degree: 3, accidental: '♯' },
  5: { degree: 4, accidental: '' },
  6: { degree: 4, accidental: '♯' },
  7: { degree: 5, accidental: '' },
  8: { degree: 6, accidental: '' },
  9: { degree: 6, accidental: '♯' },
  10: { degree: 7, accidental: '' },
  11: { degree: 7, accidental: '♯' },
}

const LETTER_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
}

const CHORD_SYMBOL =
  /^([A-Ga-g])([#b♯♭]?)(.*?)(?:\/([A-Ga-g])([#b♯♭]?))?$/

type ChordKind = 'major' | 'minor' | 'dim' | 'halfdim' | 'aug'

function pitchClass(letter: string, accidental: string): number {
  let n = LETTER_PC[letter.toUpperCase()] ?? 0
  if (accidental === '#' || accidental === '♯') n += 1
  if (accidental === 'b' || accidental === '♭') n -= 1
  return (n + 12) % 12
}

function classifyQuality(quality: string): { kind: ChordKind; suffix: string } {
  const q = quality.trim()
  if (!q) return { kind: 'major', suffix: '' }

  if (/^(?:m7b5|min7b5|ø)/i.test(q)) {
    const rest = q.replace(/^(?:m7b5|min7b5|ø7?)/i, '')
    return { kind: 'halfdim', suffix: rest || '7' }
  }
  if (/^(?:dim|°)/i.test(q) || /^o(?=\d|$)/.test(q)) {
    return { kind: 'dim', suffix: q.replace(/^(?:dim|°|o)/i, '') }
  }
  if (/^(?:aug|\+)/i.test(q)) {
    return { kind: 'aug', suffix: q.replace(/^(?:aug|\+)/i, '') }
  }
  if (/^min/i.test(q)) return { kind: 'minor', suffix: q.slice(3) }
  if (/^m(?!aj)/i.test(q)) return { kind: 'minor', suffix: q.slice(1) }
  return { kind: 'major', suffix: q }
}

function romanCore(kind: ChordKind, degree: DegreeSpell['degree']): string {
  const upper = ROMAN[degree - 1]!
  if (kind === 'minor' || kind === 'dim' || kind === 'halfdim') return upper.toLowerCase()
  return upper
}

function kindMark(kind: ChordKind): string {
  if (kind === 'dim') return '°'
  if (kind === 'halfdim') return 'ø'
  if (kind === 'aug') return '+'
  return ''
}

function degreeRoman(
  pc: number,
  tonicPc: number,
  minorKey: boolean,
  kind: ChordKind,
  suffix: string,
): string {
  const offset = (pc - tonicPc + 12) % 12
  const spell = (minorKey ? MINOR_SPELL : MAJOR_SPELL)[offset]!
  return `${spell.accidental}${romanCore(kind, spell.degree)}${kindMark(kind)}${suffix}`
}

function bassRoman(pc: number, tonicPc: number, minorKey: boolean): string {
  const offset = (pc - tonicPc + 12) % 12
  const spell = (minorKey ? MINOR_SPELL : MAJOR_SPELL)[offset]!
  return `${spell.accidental}${ROMAN[spell.degree - 1]}`
}

/**
 * Аккорд → римская ступень относительно тональности.
 * Мажор — прописные, минор — строчные. Нераспознанное оставляем как есть.
 */
export function chordToRoman(symbol: string, key: string): string {
  const raw = symbol.trim()
  if (!raw) return symbol

  const normalized = raw.replace(/♯/g, '#').replace(/♭/g, 'b')
  const match = normalized.match(CHORD_SYMBOL)
  if (!match) return symbol

  const quality = match[3] ?? ''
  // Хвост после корня должен быть качеством аккорда, не словом.
  if (quality && !/^(?:maj|min|dim|aug|sus|add|m|M|°|ø|\+|\d)/i.test(quality) && quality !== '') {
    if (!/^(?:sus|add|maj|dim|aug|min)/i.test(quality) && !/^[mM°ø+\d]/.test(quality)) {
      return symbol
    }
  }

  const { root, minor } = parseKey(key || 'C')
  const tonicPc = semitoneIndex(root)
  const rootPc = pitchClass(match[1]!, match[2] ?? '')
  const { kind, suffix } = classifyQuality(quality)
  const head = degreeRoman(rootPc, tonicPc, minor, kind, suffix)

  const bassLetter = match[4]
  if (!bassLetter) return head
  const bassPc = pitchClass(bassLetter, match[5] ?? '')
  if (bassPc === rootPc) return head
  return `${head}/${bassRoman(bassPc, tonicPc, minor)}`
}
