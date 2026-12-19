import type { SectionType } from '~~/shared/types'

/**
 * Shared EN / RO / RU section-header vocabulary for lyrics + chord parsers.
 * Longer aliases first so «prerefren» wins over «refren», «verse» over «v».
 * Bare «C» / «B» are omitted — they are chords, not Chorus / Bridge.
 */
export const SECTION_NAME_PATTERN =
  '(?:prerefren|pre[-\\s]?refren|pre[-\\s]?chorus|pre[-\\s]?ch\\.?|предприпев|пред[-\\s]?припев|introducere|intro|outro|ending|coda|кода|chorus|refrain|ref\\.?|припев|refren|bridge|бридж|punte|verse|куплет|vers\\.?|strofa|strofă|tag|тэг|тег|hook|interlude|solo|instrumental|inst\\.?|проигрыш|вступление|интро|аутро|конец|section|секция|vs\\.?|pc\\.?|ch\\.?|cho|br\\.?|v|куп\\.?)'

export type MatchedSectionHeader = {
  type: SectionType
  /** Optional ordinal from «Strofa 1» / «1 Verse» / «V2» */
  number: string | null
}

const SHORT_HEADER_RE = /^(?:v|vs\.?|ch\.?|cho|br\.?|pc\.?|ref\.?|vers\.?|куп\.?)$/i

/** Strip wrapping quotes/brackets and trailing `: . —` so `"Strofa 1:"` / `[V1]` match. */
export function normalizeHeaderCandidate(line: string): string {
  return line
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/^#+\s*/, '')
    .replace(/^["'«»„“[({=*_\-–—]+/, '')
    .replace(/["'«»„“\])}=*_\-–—]+$/, '')
    .trim()
    .replace(/[:.\-–—]+\s*$/, '')
    .trim()
}

const ALIASES: { type: SectionType; re: RegExp }[] = [
  {
    type: 'prechorus',
    re: /^(?:prerefren|pre[-\s]?refren|pre[-\s]?chorus|pre[-\s]?ch\.?|предприпев|пред[-\s]?припев|pc\.?)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'verse',
    re: /^(?:strofa|strofă|verse|куплет|куп\.?|vers\.?|vs\.?|v)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'chorus',
    re: /^(?:chorus|refrain|ref\.?|припев|refren|hook|cho|ch\.?)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'bridge',
    re: /^(?:bridge|бридж|punte|br\.?)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'intro',
    re: /^(?:introducere|intro|вступление|интро)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'outro',
    re: /^(?:outro|ending|coda|кода|конец|аутро)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'instrumental',
    re: /^(?:interlude|instrumental|inst\.?|solo|проигрыш)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    type: 'tag',
    re: /^(?:tag|тэг|тег)(?=$|[\s.:\-–—#\d])/i,
  },
  {
    // Canonical English label from serialize — must not become a lyric line
    type: 'custom',
    re: /^(?:section|секция)(?=$|[\s.:\-–—#\d])/i,
  },
]

/** Roman I–XII for «vers I» / «Verse II» — not a lyric line on its own. */
const ROMAN_ORDINAL = '(?:XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)'
const ROMAN_VALUE: Record<string, string> = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
  VII: '7',
  VIII: '8',
  IX: '9',
  X: '10',
  XI: '11',
  XII: '12',
}

const HEADER_TAIL_RE = new RegExp(
  `^(?:[:.\\-–—#]*)?(?:\\s*(?:(?:no|nr|n[ºo°])\\.?\\s*)?#?\\s*(?:(\\d+)|(${ROMAN_ORDINAL}))(?:\\s*[&и,/]\\s*(?:\\d+|${ROMAN_ORDINAL}))?)?(?:\\s*[([]?\\s*[x×]\\s*\\d+\\s*[)\\]]?)?\\s*[:.\\-–—]*$`,
  'i',
)

function ordinalFromTail(arabic: string | undefined, roman: string | undefined): string | null {
  if (arabic) return arabic
  if (!roman) return null
  return ROMAN_VALUE[roman.toUpperCase()] ?? null
}

function aliasHit(raw: string): MatchedSectionHeader | null {
  for (const { type, re } of ALIASES) {
    const m = raw.match(re)
    if (!m) continue
    const rest = raw.slice(m[0].length)
    const tail = rest.match(HEADER_TAIL_RE)
    if (!tail) return null
    const glued = m[0].match(/(\d+)$/)?.[1] ?? null
    return { type, number: ordinalFromTail(tail[1], tail[2]) ?? glued }
  }
  return null
}

/**
 * Whole-line section header → type + optional number.
 * Accepts: Strofa 1 / "Prerefren:" / 2 Verse / V1 / Chorus 1 & 2 / [Bridge] / Verse #2 / vers II
 */
export function matchSectionHeader(line: string): MatchedSectionHeader | null {
  const raw = normalizeHeaderCandidate(line)
  if (!raw) return null

  // «1 Strofa» / «2 Verse» / «1. V» / «II Vers»
  const leadingNum = raw.match(new RegExp(`^(\\d+|${ROMAN_ORDINAL})[.)]?\\s+(.+)$`, 'i'))
  if (leadingNum) {
    const inner = matchSectionHeader(leadingNum[2]!)
    if (inner) {
      const n = /^\d+$/.test(leadingNum[1]!)
        ? leadingNum[1]!
        : ROMAN_VALUE[leadingNum[1]!.toUpperCase()] ?? null
      return { type: inner.type, number: inner.number ?? n }
    }
  }

  return aliasHit(raw)
}

function allowInlineRemainder(prefix: string, header: MatchedSectionHeader, shouted: boolean): boolean {
  if (header.number) return true
  if (SHORT_HEADER_RE.test(normalizeHeaderCandidate(prefix))) return true
  return shouted
}

/** Header at the start of a line, with optional lyric/chord remainder. */
export function splitSectionHeaderPrefix(line: string): {
  header: MatchedSectionHeader
  rest: string
} | null {
  const trimmed = line.replace(/\u00a0/g, ' ').trim()
  if (!trimmed) return null

  const whole = matchSectionHeader(trimmed)
  if (whole) return { header: whole, rest: '' }

  const punctuated = trimmed.match(/^(.+?)(?:\s*[:–—]\s+|\s+-\s+)(.+)$/)
  if (punctuated) {
    const header = matchSectionHeader(punctuated[1]!)
    if (header) return { header, rest: punctuated[2]!.trim() }
  }

  const tokens = trimmed.split(/\s+/)
  const maxPrefix = Math.min(4, tokens.length - 1)
  for (let n = maxPrefix; n >= 1; n--) {
    const prefix = tokens.slice(0, n).join(' ')
    const header = matchSectionHeader(prefix)
    if (!header) continue
    const rest = tokens.slice(n).join(' ').trim()
    if (!rest) return { header, rest: '' }
    const shouted = prefix === prefix.toUpperCase() && /[A-ZА-ЯĂÂÎȘȚ]/i.test(prefix)
    if (allowInlineRemainder(prefix, header, shouted)) return { header, rest }
  }

  return null
}
