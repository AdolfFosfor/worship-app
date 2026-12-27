import type { ChordChart, LyricBlock, SectionType, SongLyricsDoc } from '~~/shared/types'
import { uid } from '../uid'
import { createLyricLine } from './normalize'
import { refreshLyricTitles } from './sectionTitle'
import { rematchLyricChartSections } from './rematch'

function withDoc(doc: SongLyricsDoc, mutate: (draft: SongLyricsDoc) => void): SongLyricsDoc {
  const draft = JSON.parse(JSON.stringify(doc)) as SongLyricsDoc
  mutate(draft)
  return draft
}

export function addLyricBlock(
  doc: SongLyricsDoc,
  type: SectionType,
  chart?: ChordChart | null,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    d.blocks.push({
      id: uid('blk'),
      type,
      chartSectionId: chart?.sections.find((s) => s.type === type)?.id ?? null,
      lines: [createLyricLine()],
    })
    refreshLyricTitles(d.blocks)
  })
}

export function removeLyricBlock(doc: SongLyricsDoc, blockId: string): SongLyricsDoc {
  return withDoc(doc, (d) => {
    d.blocks = d.blocks.filter((b) => b.id !== blockId)
    refreshLyricTitles(d.blocks)
  })
}

export function duplicateLyricBlock(doc: SongLyricsDoc, blockId: string): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const idx = d.blocks.findIndex((b) => b.id === blockId)
    if (idx < 0) return
    const source = d.blocks[idx]!
    const copy: LyricBlock = {
      ...source,
      id: uid('blk'),
      lines: source.lines.map((l) => createLyricLine(l.text)),
    }
    d.blocks.splice(idx + 1, 0, copy)
    refreshLyricTitles(d.blocks)
  })
}

export function moveLyricBlock(
  doc: SongLyricsDoc,
  blockId: string,
  toIndex: number,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const fromIdx = d.blocks.findIndex((b) => b.id === blockId)
    if (fromIdx < 0) return
    const [block] = d.blocks.splice(fromIdx, 1)
    if (!block) return
    let insertAt = toIndex
    if (fromIdx < insertAt) insertAt -= 1
    insertAt = Math.max(0, Math.min(insertAt, d.blocks.length))
    d.blocks.splice(insertAt, 0, block)
    refreshLyricTitles(d.blocks)
  })
}

export function setLyricBlockType(
  doc: SongLyricsDoc,
  blockId: string,
  type: SectionType,
  chart?: ChordChart | null,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const block = d.blocks.find((b) => b.id === blockId)
    if (block) {
      block.type = type
      block.title = undefined
      refreshLyricTitles(d.blocks)
    }
    if (chart) rematchLyricChartSections(d.blocks, chart)
  })
}

export function setLyricLineText(
  doc: SongLyricsDoc,
  blockId: string,
  lineId: string,
  text: string,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const block = d.blocks.find((b) => b.id === blockId)
    const line = block?.lines.find((l) => l.id === lineId)
    if (!line) return
    const next = text.replace(/\r\n/g, '\n')
    line.text = next
    line.anchors = line.anchors.map((a) => ({
      ...a,
      offset: Math.max(0, Math.min(a.offset, next.length)),
    }))
  })
}

export function addLyricLine(
  doc: SongLyricsDoc,
  blockId: string,
  afterLineId?: string | null,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const block = d.blocks.find((b) => b.id === blockId)
    if (!block) return
    const idx = afterLineId ? block.lines.findIndex((l) => l.id === afterLineId) : -1
    block.lines.splice(idx < 0 ? block.lines.length : idx + 1, 0, createLyricLine())
  })
}

export function removeLyricLine(
  doc: SongLyricsDoc,
  blockId: string,
  lineId: string,
): SongLyricsDoc {
  return withDoc(doc, (d) => {
    const block = d.blocks.find((b) => b.id === blockId)
    if (!block) return
    if (block.lines.length <= 1) {
      block.lines = [createLyricLine()]
      return
    }
    block.lines = block.lines.filter((l) => l.id !== lineId)
  })
}
