import type { ChordChart, LyricBlock, SectionType, SongLyricsDoc } from '~~/shared/types'
import { matchSectionHeader, splitSectionHeaderPrefix } from '~/utils/music/sectionHeaders'
import { uid } from '../uid'
import { createLyricLine } from './normalize'
import { nextChartSectionId } from './rematch'
import { englishSectionTitle, lyricsBlockDisplayTitle, refreshLyricTitles } from './sectionTitle'

function isHeaderLine(line: string): boolean {
  return Boolean(matchSectionHeader(line) || splitSectionHeaderPrefix(line))
}

function hasLyricText(block: LyricBlock): boolean {
  return block.lines.some((l) => l.text.trim().length > 0)
}

function cleanLyricLine(raw: string): string {
  return raw.trim().replace(/[ \t]+/g, ' ')
}

function looksLikeTitleLine(line: string): boolean {
  const text = cleanLyricLine(line)
  if (!text || text.length > 64) return false
  if (matchSectionHeader(text)) return false
  const words = text.split(/\s+/)
  return words.length <= 8 && !/[,:;!?]$/.test(text)
}

/** Drop a leading song title when the paste already has section headers. */
function stripLeadingTitle(lines: string[]): string[] {
  let i = 0
  while (i < lines.length && !cleanLyricLine(lines[i]!)) i++
  if (i >= lines.length) return lines
  if (!looksLikeTitleLine(lines[i]!)) return lines

  let j = i + 1
  while (j < lines.length && !cleanLyricLine(lines[j]!)) j++
  if (j >= lines.length) return lines
  if (!isHeaderLine(lines[j]!)) return lines
  return lines.slice(j)
}

function stanzaChunks(lines: string[]): string[][] {
  const chunks: string[][] = []
  let current: string[] = []
  for (const raw of lines) {
    const text = cleanLyricLine(raw)
    if (!text) {
      if (current.length) {
        chunks.push(current)
        current = []
      }
      continue
    }
    current.push(text)
  }
  if (current.length) chunks.push(current)
  return chunks
}

/** Build lyrics_doc from plain text; optionally reuse anchors from previous doc by block+line index. */
export function parsePlainLyrics(
  plain: string,
  chart?: ChordChart | null,
  previous?: SongLyricsDoc | null,
): SongLyricsDoc | null {
  const trimmed = plain.replace(/\r\n/g, '\n').trim()
  if (!trimmed) return null

  const sourceLines = stripLeadingTitle(trimmed.split('\n'))
  const blocks: LyricBlock[] = []
  let current: LyricBlock | null = null
  const usedSections = new Set<string>()
  const hasAnyHeader = sourceLines.some(isHeaderLine)

  function startBlock(type: SectionType, title: string): LyricBlock {
    current = {
      id: uid('blk'),
      type,
      title,
      chartSectionId: nextChartSectionId(chart, type, usedSections),
      lines: [],
    }
    blocks.push(current)
    return current
  }

  if (!hasAnyHeader) {
    for (const chunk of stanzaChunks(sourceLines)) {
      startBlock('verse', englishSectionTitle('verse')).lines.push(...chunk.map((text) => createLyricLine(text)))
    }
  } else {
    for (const raw of sourceLines) {
      const split = splitSectionHeaderPrefix(raw)
      if (split) {
        const block = startBlock(split.header.type, englishSectionTitle(split.header.type, split.header.number))
        if (split.rest) block.lines.push(createLyricLine(cleanLyricLine(split.rest)))
        continue
      }
      const text = cleanLyricLine(raw)
      if (!text) continue
      const block = current ?? startBlock('verse', englishSectionTitle('verse'))
      block.lines.push(createLyricLine(text))
    }
  }

  const kept = blocks.filter((b) => b.type !== 'custom' || hasLyricText(b))

  if (!kept.length) return null
  for (const block of kept) {
    if (block.lines.length === 0) block.lines.push(createLyricLine())
  }
  refreshLyricTitles(kept)

  if (previous?.blocks.length) reuseAnchors(kept, previous)

  return { v: 1, blocks: kept }
}

function reuseAnchors(next: LyricBlock[], previous: SongLyricsDoc) {
  for (let bi = 0; bi < next.length; bi++) {
    const nb = next[bi]!
    const pb =
      previous.blocks.find((b) => b.type === nb.type && (b.title ?? '') === (nb.title ?? '')) ??
      previous.blocks.find((b) => b.type === nb.type) ??
      previous.blocks[bi]
    if (!pb) continue
    if (!nb.chartSectionId && pb.chartSectionId) nb.chartSectionId = pb.chartSectionId
    for (let li = 0; li < nb.lines.length; li++) {
      const nl = nb.lines[li]!
      const pl = pb.lines[li]
      if (!pl?.anchors.length) continue
      if (pl.text === nl.text) {
        nl.anchors = pl.anchors.map((a) => ({
          ...a,
          offset: Math.min(a.offset, nl.text.length),
        }))
      }
    }
  }
}

export function serializeLyricsDoc(doc: SongLyricsDoc | null | undefined): string {
  if (!doc?.blocks.length) return ''
  const parts: string[] = []
  for (const block of doc.blocks) {
    if (block.type === 'custom' && !hasLyricText(block)) continue
    const header = lyricsBlockDisplayTitle(doc.blocks, block.id)
    parts.push(`${header}:`)
    for (const line of block.lines) {
      const text = line.text.trim()
      if (!text) continue
      if (matchSectionHeader(text)) continue
      parts.push(line.text)
    }
    parts.push('')
  }
  return parts.join('\n').trim()
}
