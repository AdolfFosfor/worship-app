import type { LyricBlock, SectionType } from '~~/shared/types'
import { SECTION_LABELS } from '~~/shared/types'
import { sectionAutoTitle } from '../chart/types'

/**
 * Display title for a lyrics block: Verse 1, Chorus 2, Tag…
 * Matches chart stage auto-titles; ignores stored RO/RU synonyms.
 */
export function lyricsBlockDisplayTitle(
  blocks: Array<Pick<LyricBlock, 'id' | 'type' | 'title'>>,
  blockId: string,
): string {
  const block = blocks.find((b) => b.id === blockId)
  if (block?.type === 'custom' && block.title?.trim()) return block.title.trim()
  return sectionAutoTitle(blocks, blockId)
}

/** Canonical English title when parsing/storing a header with optional number. */
export function englishSectionTitle(type: SectionType, n?: string | number | null): string {
  const label = SECTION_LABELS[type] ?? SECTION_LABELS.custom
  const num = n == null ? '' : String(n).trim()
  return num ? `${label} ${num}` : label
}

export function refreshLyricTitles(blocks: LyricBlock[]) {
  for (const block of blocks) {
    block.title = lyricsBlockDisplayTitle(blocks, block.id)
  }
}
