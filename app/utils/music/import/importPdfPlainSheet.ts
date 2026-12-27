import { isPlainChordLine, isPlainSheetHeader, normalizePlainSheet } from '~/utils/music/plainChordSheet'
import { extractPdfLayoutLines, type PdfLayoutLine, type PdfLayoutPart } from './extractPdfText'

type Span = { x: number; w: number; start: number; length: number }

type LayoutRow = {
  line: PdfLayoutLine
  text: string
  spans: Span[]
  chord: boolean
}

function isNoise(text: string): boolean {
  const t = text.trim()
  if (/^https?:\/\//i.test(t)) return true
  if (/^(?:page|стр\.?|страница)\s*\d+/i.test(t)) return true
  if (/holychords|ultimate[- ]?guitar|chordie|copyright|©/i.test(t)) return true
  if (/^(?:слова|аккорды|скачать|перевод)$/i.test(t)) return true
  return false
}

/** Склеивает фрагменты строки и запоминает, где каждый лежит по X. */
function buildRow(line: PdfLayoutLine): LayoutRow {
  let text = ''
  const spans: Span[] = []
  let prev: PdfLayoutPart | null = null

  for (const part of line.parts) {
    const raw = part.str.replace(/\u00a0/g, ' ')
    const lead = raw.length - raw.trimStart().length
    const body = raw.trim()
    if (!body) continue
    const charW = part.w / Math.max(1, raw.length)
    const x = part.x + lead * charW
    const w = body.length * charW

    if (prev) {
      const gap = x - (prev.x + prev.w)
      const spaced = lead > 0 || /\s$/.test(prev.str) || gap > Math.max(prev.h * 0.18, 1)
      if (spaced) text += ' '
    }
    spans.push({ x, w, start: text.length, length: body.length })
    text += body
    prev = { ...part, x, w }
  }

  return { line, text, spans, chord: isPlainChordLine(text) }
}

function median(values: number[], fallback: number): number {
  if (!values.length) return fallback
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

function charWidthOf(rows: LayoutRow[]): number {
  const widths: number[] = []
  for (const row of rows) {
    if (row.chord) continue
    for (const span of row.spans) {
      if (span.length >= 3) widths.push(span.w / span.length)
    }
  }
  if (!widths.length) {
    for (const row of rows) {
      for (const span of row.spans) widths.push(span.w / span.length)
    }
  }
  return Math.max(1, median(widths, 6))
}

/** Колонка символа в строке текста, над которой стоит X. */
function columnAt(row: LayoutRow, x: number, charW: number): number {
  const spans = row.spans
  const first = spans[0]!
  if (x <= first.x) return 0
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i]!
    const right = span.x + span.w
    if (x <= right) {
      if (x < span.x) return span.start
      return span.start + Math.round(((x - span.x) / Math.max(span.w, 0.01)) * span.length)
    }
    const next = spans[i + 1]
    if (next && x < next.x) return span.start + span.length
  }
  const last = spans[spans.length - 1]!
  return last.start + last.length + Math.round((x - (last.x + last.w)) / charW)
}

/** Отдельные аккорды строки с их X. */
function chordPieces(row: LayoutRow): Array<{ x: number; text: string }> {
  const pieces: Array<{ x: number; text: string }> = []
  for (const span of row.spans) {
    const body = row.text.slice(span.start, span.start + span.length)
    const charW = span.w / Math.max(1, span.length)
    for (const match of body.matchAll(/\S+/g)) {
      pieces.push({ x: span.x + (match.index ?? 0) * charW, text: match[0] })
    }
  }
  // Склеиваем разорванные PDF-фрагменты одного аккорда: «C» + «m7»
  const merged: Array<{ x: number; text: string }> = []
  let cursor = 0
  for (const piece of pieces) {
    const index = row.text.indexOf(piece.text, cursor)
    const prev = merged[merged.length - 1]
    if (prev && index === cursor && cursor > 0) prev.text += piece.text
    else merged.push({ ...piece })
    cursor = index + piece.text.length
  }
  return merged
}

function renderChordRow(row: LayoutRow, toColumn: (x: number) => number): string {
  let out = ''
  for (const piece of chordPieces(row)) {
    const target = Math.max(0, toColumn(piece.x))
    const start = out ? Math.max(target, out.length + 1) : target
    out = out.padEnd(start, ' ') + piece.text
  }
  return out
}

function sameColumn(a: LayoutRow, b: LayoutRow): boolean {
  return a.line.page === b.line.page && a.line.column === b.line.column
}

export function layoutLinesToPlainSheet(lines: PdfLayoutLine[]): string {
  const rows = lines.map(buildRow).filter((row) => row.text && !isNoise(row.text))
  const out: string[] = []

  let i = 0
  while (i < rows.length) {
    let end = i + 1
    while (end < rows.length && sameColumn(rows[i]!, rows[end]!)) end++
    const column = rows.slice(i, end)
    i = end

    const charW = charWidthOf(column)
    const origin = Math.min(...column.map((row) => row.spans[0]!.x))
    const gaps: number[] = []
    for (let k = 1; k < column.length; k++) gaps.push(column[k - 1]!.line.y - column[k]!.line.y)
    const lineGap = median(gaps.filter((g) => g > 0), 12)
    const indentOf = (row: LayoutRow) => {
      const indent = Math.round((row.spans[0]!.x - origin) / charW)
      return indent >= 2 ? indent : 0
    }

    if (out.length && out[out.length - 1] !== '') out.push('')

    column.forEach((row, k) => {
      const prev = column[k - 1]
      if (prev) {
        const gap = prev.line.y - row.line.y
        const headerBreak = isPlainSheetHeader(row.text) && !isPlainSheetHeader(prev.text)
        if ((gap > lineGap * 1.6 || headerBreak) && out[out.length - 1] !== '') out.push('')
      }

      if (!row.chord) {
        out.push(' '.repeat(indentOf(row)) + row.text)
        return
      }

      const next = column[k + 1]
      const lyricBelow =
        next &&
        !next.chord &&
        !isPlainSheetHeader(next.text) &&
        row.line.y - next.line.y <= lineGap * 1.6
          ? next
          : null

      if (lyricBelow) {
        const indent = indentOf(lyricBelow)
        const lyricX = lyricBelow.spans[0]!.x
        out.push(
          renderChordRow(row, (x) =>
            x < lyricX
              ? indent - Math.round((lyricX - x) / charW)
              : indent + columnAt(lyricBelow, x, charW),
          ),
        )
        return
      }

      out.push(renderChordRow(row, (x) => Math.round((x - origin) / charW)))
    })
  }

  return (normalizePlainSheet(out.join('\n')) ?? '').replace(/\n{3,}/g, '\n\n')
}

/** PDF → простой текст с аккордами над строками, как на holychords. */
export async function importPdfPlainSheet(file: File): Promise<string> {
  const lines = await extractPdfLayoutLines(file)
  const text = layoutLinesToPlainSheet(lines)
  if (!text.trim()) throw new Error('PDF_EMPTY')
  return text
}
