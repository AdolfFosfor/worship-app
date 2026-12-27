import { normalizeRoot, parseKeyParts, shiftRoot } from '~/utils/music/keys'
import { matchSectionHeader, splitSectionHeaderPrefix } from '~/utils/music/sectionHeaders'

export type PlainSheetSegment = {
  text: string
  chord: boolean
}

export type PlainSheetLine = {
  segments: PlainSheetSegment[]
}

/** Корень + качество + бас. Кириллические двойники латиницы встречаются в PDF. */
const ROOT = '[A-HАВСЕ](?:#|b|♯|♭)?'
const QUALITY =
  '(?:maj|min|dim|aug|sus|add|alt|no|omit|m|M|°|ø|Δ|\\+|-|\\d|/\\d|#|b|♯|♭|\\((?:#|b|♯|♭|add|sus|maj|m|no|omit|\\+|-|,|\\d)+\\))*'
const CHORD_RE = new RegExp(`^(${ROOT})(${QUALITY})(?:/(${ROOT}))?$`)
const FILLER_RE =
  /^(?:\|+:?|:?\|+|[/\-–—·•,.%]+|\(?[x×х]\s*\d+\)?|\(?\d+\s*[x×х]\)?|N\.?C\.?|\(|\)|\[|\])$/i

const CYRILLIC_ROOTS: Record<string, string> = { А: 'A', В: 'B', С: 'C', Е: 'E' }

function asciiRoot(root: string): string {
  const letter = CYRILLIC_ROOTS[root[0]!] ?? root[0]!
  return (letter + root.slice(1)).replace('♯', '#').replace('♭', 'b')
}

type Token = {
  start: number
  end: number
  text: string
  kind: 'chord' | 'filler' | 'other'
}

function tokenize(line: string, from = 0): Token[] {
  const tokens: Token[] = []
  const re = /\S+/g
  re.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = re.exec(line))) {
    const raw = match[0]
    const start = match.index
    if (FILLER_RE.test(raw)) {
      tokens.push({ start, end: start + raw.length, text: raw, kind: 'filler' })
      continue
    }
    if (CHORD_RE.test(raw)) {
      tokens.push({ start, end: start + raw.length, text: raw, kind: 'chord' })
      continue
    }
    // (C) / [G/B] / C,
    const wrapped = raw.match(/^([([|]*)(.+?)([)\]|,]*)$/)
    if (wrapped && (wrapped[1] || wrapped[3]) && CHORD_RE.test(wrapped[2]!)) {
      const lead = wrapped[1]!.length
      const core = wrapped[2]!
      if (lead) tokens.push({ start, end: start + lead, text: wrapped[1]!, kind: 'filler' })
      tokens.push({ start: start + lead, end: start + lead + core.length, text: core, kind: 'chord' })
      if (wrapped[3]) {
        tokens.push({
          start: start + lead + core.length,
          end: start + raw.length,
          text: wrapped[3],
          kind: 'filler',
        })
      }
      continue
    }
    // C|G или C-G
    if (/[|\-–]/.test(raw)) {
      const pieces = raw.split(/([|\-–]+)/)
      if (pieces.every((p) => !p || /^[|\-–]+$/.test(p) || CHORD_RE.test(p))) {
        let cursor = start
        for (const piece of pieces) {
          if (!piece) continue
          tokens.push({
            start: cursor,
            end: cursor + piece.length,
            text: piece,
            kind: /^[|\-–]+$/.test(piece) ? 'filler' : 'chord',
          })
          cursor += piece.length
        }
        continue
      }
    }
    tokens.push({ start, end: start + raw.length, text: raw, kind: 'other' })
  }
  return tokens
}

function isChordRun(tokens: Token[]): boolean {
  return tokens.some((t) => t.kind === 'chord') && tokens.every((t) => t.kind !== 'other')
}

/** Аккорды строки: вся строка из аккордов или «Intro: G D C». */
function chordTokens(line: string): Token[] {
  if (!line.trim()) return []
  const tokens = tokenize(line)
  if (isChordRun(tokens)) return tokens

  const split = splitSectionHeaderPrefix(line)
  // «Вступ: G D» — любая короткая подпись с двоеточием
  const labeled = split?.rest || line.match(/^\s*[^\s:][^:]{0,24}:\s+(\S.*)$/)?.[1]?.trim()
  if (!labeled) return []
  const restCount = labeled.split(/\s+/).length
  const words = [...line.matchAll(/\S+/g)]
  const first = words[words.length - restCount]
  if (!first || first.index == null) return []
  const rest = tokenize(line, first.index)
  if (!isChordRun(rest)) return []
  if (!split?.rest && rest.filter((t) => t.kind === 'chord').length < 2) return []
  return rest
}

export function isPlainChordLine(line: string): boolean {
  if (!line.trim()) return false
  return isChordRun(tokenize(line))
}

type Notation = {
  /** H = си. */
  german: boolean
  /** B = си-бемоль (только если в листе нет явного Bb). */
  flatB: boolean
}

type TransposeOpts = Notation & {
  semitones: number
  preferFlats: boolean
}

function internationalRoot(root: string, notation: Notation): string {
  const ascii = asciiRoot(root)
  if (ascii[0] === 'H') return `B${ascii.slice(1)}`
  if (notation.flatB && ascii === 'B') return 'Bb'
  return ascii
}

function transposeRoot(root: string, opts: TransposeOpts): string {
  const next = shiftRoot(internationalRoot(root, opts), opts.semitones, opts.preferFlats)
  if (!opts.german) return next
  if (next === 'B') return 'H'
  // Явный Bb: одиночное B после сдвига можно прочитать неверно
  if (next === 'A#') return 'Bb'
  return next
}

function transposeChord(symbol: string, opts: TransposeOpts): string {
  const match = symbol.match(CHORD_RE)
  if (!match) return symbol
  const root = transposeRoot(match[1]!, opts)
  const quality = match[2] ?? ''
  const bass = match[3] ? `/${transposeRoot(match[3], opts)}` : ''
  return `${root}${quality}${bass}`
}

function detectNotation(lines: string[]): Notation {
  let german = false
  let explicitBb = false
  for (const line of lines) {
    for (const token of chordTokens(line)) {
      const match = token.kind === 'chord' ? token.text.match(CHORD_RE) : null
      if (!match) continue
      for (const raw of [match[1], match[3]]) {
        if (!raw) continue
        const root = asciiRoot(raw)
        if (root[0] === 'H') german = true
        if (root === 'Bb' || root === 'A#') explicitBb = true
      }
    }
  }
  return { german, flatB: german && !explicitBb }
}

function transposeLine(line: string, opts: TransposeOpts): string {
  const tokens = chordTokens(line)
  if (!tokens.length) return line

  let out = line.slice(0, tokens[0]!.start)
  let prevEnd = tokens[0]!.start
  tokens.forEach((token, index) => {
    if (index > 0) {
      const gap = line.slice(prevEnd, token.start)
      if (gap.length && !gap.trim()) {
        // Сохраняем колонку аккорда над слогом
        const width = Math.max(1, token.start - out.length)
        out += ' '.repeat(width)
      } else {
        out += gap
      }
    }
    out += token.kind === 'chord' ? transposeChord(token.text, opts) : token.text
    prevEnd = token.end
  })
  return out + line.slice(prevEnd)
}

export function prefersFlats(key: string | null | undefined): boolean {
  if (!key) return false
  const parts = parseKeyParts(key)
  if (parts.accidental === 'b') return true
  if (parts.accidental === '#') return false
  return parts.minor
    ? ['D', 'G', 'C', 'F'].includes(parts.letter)
    : parts.letter === 'F'
}

/** Транспонирует только строки аккордов, слова песни не трогает. */
export function transposePlainSheet(
  text: string | null | undefined,
  semitones: number,
  targetKey?: string | null,
): string {
  if (!text) return ''
  if (!semitones) return text
  const lines = text.split('\n')
  const opts: TransposeOpts = {
    ...detectNotation(lines),
    semitones,
    preferFlats: prefersFlats(targetKey),
  }
  return lines.map((line) => transposeLine(line, opts)).join('\n')
}

export function parsePlainSheet(text: string | null | undefined): PlainSheetLine[] {
  return (text ?? '').split('\n').map((line) => {
    const chords = chordTokens(line).filter((t) => t.kind === 'chord')
    if (!chords.length) return { segments: [{ text: line, chord: false }] }
    const segments: PlainSheetSegment[] = []
    let cursor = 0
    for (const chord of chords) {
      if (chord.start > cursor) {
        segments.push({ text: line.slice(cursor, chord.start), chord: false })
      }
      segments.push({ text: chord.text, chord: true })
      cursor = chord.end
    }
    if (cursor < line.length) segments.push({ text: line.slice(cursor), chord: false })
    return { segments }
  })
}

/** Тональность по первому аккорду листа. */
export function guessPlainSheetKey(text: string): string | null {
  const lines = text.split('\n')
  const notation = detectNotation(lines)
  for (const line of lines) {
    const first = chordTokens(line).find((t) => t.kind === 'chord')
    if (!first) continue
    const match = first.text.match(CHORD_RE)
    if (!match) continue
    const root = internationalRoot(match[1]!, notation)
    const quality = match[2] ?? ''
    const minor = /^(?:m(?!aj)|min)/.test(quality)
    return minor ? `${root}m` : root
  }
  return null
}

/** Румынская запись минора строчной буквой: c#7 → C#m7. */
function upperMinorChord(token: string): string | null {
  const match = token.match(/^([a-h](?:#|b)?)(\d*)$/)
  if (!match) return null
  return `${match[1]![0]!.toUpperCase()}${match[1]!.slice(1)}m${match[2]}`
}

function normalizeLowerMinor(line: string): string {
  const words = line.split(/\s+/).filter(Boolean)
  if (!words.some((w) => CHORD_RE.test(w)) || !words.some((w) => upperMinorChord(w))) return line
  if (!words.every((w) => CHORD_RE.test(w) || FILLER_RE.test(w) || upperMinorChord(w))) return line
  return line.replace(/(\S+)(\s*)/g, (whole, word: string, gap: string) => {
    const next = upperMinorChord(word)
    if (!next) return whole
    return next + (gap ? ' '.repeat(Math.max(1, gap.length - 1)) : '')
  })
}

const HOLYCHORDS_LINK_RE = /^(?:[^:\n]{1,40}:\s*)?https?:\/\/(?:www\.)?holychords\.pro\/\d+\/?$/i

/** Убирает служебные строки HolyChords: «Название Исполнитель» сверху и ссылку снизу. */
export function stripHolyChordsWrapper(text: string): string | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let end = lines.length
  while (end > 0 && !lines[end - 1]!.trim()) end--
  if (!end || !HOLYCHORDS_LINK_RE.test(lines[end - 1]!.trim())) return null
  const buttonCopy = /^https?:/i.test(lines[end - 1]!.trim())
  end--

  if (!buttonCopy) {
    // Ручное выделение: «____», «Исполнитель - Название», «Ссылка на песню: …»
    for (let i = end - 1; i >= Math.max(0, end - 4); i--) {
      if (/^\s*_{10,}\s*$/.test(lines[i]!)) {
        end = i
        break
      }
    }
  }

  let start = 0
  if (buttonCopy) {
    while (start < end && !lines[start]!.trim()) start++
    const first = lines[start]?.trim() ?? ''
    const next = lines[start + 1]
    if (
      first
      && next !== undefined
      && !next.trim()
      && !first.endsWith(':')
      && !chordTokens(first).length
    ) {
      start++
    }
  }
  return normalizePlainSheet(lines.slice(start, end).join('\n')) ?? ''
}

/** Приводит импортированный лист к виду, в котором аккорды распознаются. */
export function prepareImportedPlainSheet(text: string): string {
  const lines: string[] = []
  for (const raw of text.split('\n')) {
    const line = normalizeLowerMinor(raw)
    if (chordTokens(line).length) {
      lines.push(line)
      continue
    }
    // «Other: D A E» / «R: G D» — выносим подпись на отдельную строку
    const prefixed = line.match(/^\s*([^\s:][^:]{0,24}:)\s+(\S.*)$/)
    if (prefixed && isPlainChordLine(prefixed[2]!)) {
      lines.push(prefixed[1]!, prefixed[2]!)
      continue
    }
    lines.push(line)
  }
  return normalizePlainSheet(lines.join('\n')) ?? ''
}

/** Тональность с сайта; если сайт дал только тонику, лад берём по аккордам на ней. */
export function importedPlainSheetKey(text: string, siteKey: string | null | undefined): string | null {
  const match = siteKey?.trim().match(/^([A-H](?:#|b|♯|♭)?)(m|min)?$/)
  if (!match) return guessPlainSheetKey(text)
  const lines = text.split('\n')
  const notation = detectNotation(lines)
  const toRoot = (value: string) => internationalRoot(value, notation)
  const root = toRoot(match[1]!)
  if (match[2]) return `${root}m`
  let minor = 0
  let major = 0
  for (const line of lines) {
    for (const token of chordTokens(line)) {
      const chord = token.kind === 'chord' ? token.text.match(CHORD_RE) : null
      if (!chord || normalizeRoot(toRoot(chord[1]!)) !== normalizeRoot(root)) continue
      if (/^(?:m(?!aj)|min)/.test(chord[2] ?? '')) minor++
      else major++
    }
  }
  return minor > major ? `${root}m` : root
}

export function normalizePlainSheet(text: string | null | undefined): string | null {
  if (text == null) return null
  const cleaned = text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
  return cleaned.trim() ? cleaned : null
}

export function isPlainSheetHeader(line: string): boolean {
  return Boolean(matchSectionHeader(line))
}
