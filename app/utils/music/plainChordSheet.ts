import type { ChordChart, SongLyricsDoc } from '~~/shared/types'
import { normalizeLegacyChordsText, sectionAutoTitle, serializeChart } from '~/utils/music/chart'
import { parseKeyParts, shiftRoot } from '~/utils/music/keys'
import {
  autoPlaceAllBlocks,
  lyricsBlockDisplayTitle,
  parsePlainLyrics,
  resolveLyricsDoc,
} from '~/utils/music/lyrics'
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
  '(?:maj|min|dim|aug|sus|add|m|M|°|ø|\\+|-|\\d+|#|b|♯|♭|\\((?:#|b|♯|♭|add|sus|\\d+)+\\))*'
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
  if (!split?.rest) return []
  const restCount = split.rest.split(/\s+/).length
  const words = [...line.matchAll(/\S+/g)]
  const first = words[words.length - restCount]
  if (!first || first.index == null) return []
  const rest = tokenize(line, first.index)
  return isChordRun(rest) ? rest : []
}

export function isPlainChordLine(line: string): boolean {
  if (!line.trim()) return false
  return isChordRun(tokenize(line))
}

type TransposeOpts = {
  semitones: number
  preferFlats: boolean
  /** Немецкая нотация: H = B, B = Bb. */
  german: boolean
}

function transposeRoot(root: string, opts: TransposeOpts): string {
  const ascii = asciiRoot(root)
  if (opts.german) {
    const source = ascii[0] === 'H' ? `B${ascii.slice(1)}` : ascii === 'B' ? 'Bb' : ascii
    const next = shiftRoot(source, opts.semitones, opts.preferFlats)
    if (next === 'B') return 'H'
    if (next === 'Bb' || next === 'A#') return 'B'
    return next
  }
  return shiftRoot(ascii, opts.semitones, opts.preferFlats)
}

function transposeChord(symbol: string, opts: TransposeOpts): string {
  const match = symbol.match(CHORD_RE)
  if (!match) return symbol
  const root = transposeRoot(match[1]!, opts)
  const quality = match[2] ?? ''
  const bass = match[3] ? `/${transposeRoot(match[3], opts)}` : ''
  return `${root}${quality}${bass}`
}

function usesGermanNotation(lines: string[]): boolean {
  return lines.some((line) =>
    chordTokens(line).some((t) => {
      if (t.kind !== 'chord') return false
      const match = t.text.match(CHORD_RE)
      return match?.[1]?.[0] === 'H' || match?.[3]?.[0] === 'H'
    }),
  )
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
    semitones,
    preferFlats: prefersFlats(targetKey),
    german: usesGermanNotation(lines),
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
  const german = usesGermanNotation(lines)
  for (const line of lines) {
    const first = chordTokens(line).find((t) => t.kind === 'chord')
    if (!first) continue
    const match = first.text.match(CHORD_RE)
    if (!match) continue
    let root = asciiRoot(match[1]!)
    if (root[0] === 'H') root = `B${root.slice(1)}`
    else if (german && root === 'B') root = 'Bb'
    const quality = match[2] ?? ''
    const minor = /^(?:m(?!aj)|min)/.test(quality)
    return minor ? `${root}m` : root
  }
  return null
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
  return cleaned.trim() ? cleaned : ''
}

function placeChords(anchors: Array<{ offset: number; symbol: string }>): string {
  let out = ''
  for (const anchor of [...anchors].sort((a, b) => a.offset - b.offset)) {
    const start = out ? Math.max(anchor.offset, out.length + 1) : anchor.offset
    out = out.padEnd(start, ' ') + anchor.symbol
  }
  return out
}

function sectionChords(section: ChordChart['sections'][number]): string {
  return section.bars
    .map((bar) =>
      bar.items
        .filter((item) => item.kind === 'chord')
        .map((item) => (item.kind === 'chord' ? item.symbol : ''))
        .join(' '),
    )
    .filter(Boolean)
    .join(' | ')
}

type PlainSheetSource = {
  chordSheet?: string | null
  chords?: string | null
  chordChart?: ChordChart | null
  lyrics?: string | null
  lyricsDoc?: SongLyricsDoc | null
}

/** Лист песни: сохранённый или собранный из схемы и текста. */
export function resolvePlainSheet(song: PlainSheetSource | null | undefined): string {
  if (!song) return ''
  if (song.chordSheet != null) return song.chordSheet

  const chart = song.chordChart ?? null
  let doc = song.lyricsDoc?.blocks.length
    ? song.lyricsDoc
    : parsePlainLyrics(song.lyrics ?? '', chart, null)

  if (!doc?.blocks.length) {
    const legacy = chart ? serializeChart(chart) : normalizeLegacyChordsText(song.chords)
    return [legacy, song.lyrics?.trim()].filter(Boolean).join('\n\n')
  }

  const hasAnchors = doc.blocks.some((b) => b.lines.some((l) => l.anchors.length))
  if (chart && !hasAnchors) doc = autoPlaceAllBlocks(doc, chart)

  const blocks = resolveLyricsDoc(doc, chart)
  const usedSections = new Set(blocks.map((b) => b.chartSectionId).filter(Boolean))
  const sections = chart?.sections ?? []
  const parts: string[] = []
  let sectionCursor = 0

  function pushInstrumental(until: number) {
    for (; sectionCursor < until; sectionCursor++) {
      const section = sections[sectionCursor]!
      if (usedSections.has(section.id)) continue
      const chords = sectionChords(section)
      if (!chords) continue
      parts.push(`${sectionAutoTitle(sections, section.id)}:\n${chords}`)
    }
  }

  for (const block of blocks) {
    const sectionIndex = sections.findIndex((s) => s.id === block.chartSectionId)
    if (sectionIndex >= sectionCursor) {
      pushInstrumental(sectionIndex)
      sectionCursor = sectionIndex + 1
    }
    const lines = [`${lyricsBlockDisplayTitle(blocks, block.id)}:`]
    for (const line of block.lines) {
      if (line.anchors.length) lines.push(placeChords(line.anchors))
      lines.push(line.text)
    }
    parts.push(lines.join('\n'))
  }
  pushInstrumental(sections.length)

  if (!chart) {
    const legacy = normalizeLegacyChordsText(song.chords)
    if (legacy) parts.unshift(legacy)
  }

  return parts.join('\n\n')
}

export function isPlainSheetHeader(line: string): boolean {
  return Boolean(matchSectionHeader(line))
}
