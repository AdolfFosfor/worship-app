import type { ChordChart, LyricBlock, SectionType } from '~~/shared/types'

export function nextChartSectionId(
  chart: ChordChart | null | undefined,
  type: SectionType,
  used: Set<string>,
): string | null {
  const match = chart?.sections.find((s) => s.type === type && !used.has(s.id))
  if (match) used.add(match.id)
  return match?.id ?? null
}

/**
 * Bind each lyrics block to the next unused chart section of the **same type**.
 * Never fall back to another type (outro must not steal Verse 1).
 */
export function rematchLyricChartSections(blocks: LyricBlock[], chart: ChordChart) {
  const used = new Set<string>()
  for (const block of blocks) {
    block.chartSectionId = nextChartSectionId(chart, block.type, used)
  }
}
