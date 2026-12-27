import type { ChartSection } from '~~/shared/types'

/**
 * Fingerprint of bar structure + chord symbols.
 * Empty bars stay in the sequence so length/layout must match too.
 */
function sectionChordFingerprint(section: ChartSection): string {
  return section.bars
    .map((bar) => bar.items.flatMap((item) => (item.kind === 'chord' ? [item.symbol] : [])).join(' '))
    .join(' | ')
}

/**
 * On stage, omit a later section only when another section of the **same type**
 * already has the identical bar/chord sequence (Verse 2 = Verse 1, Chorus 3 = Chorus 1).
 * Intro ≠ Verse even if chords match.
 */
export function collapseIdenticalSections(sections: ChartSection[]): ChartSection[] {
  const seen = new Set<string>()
  return sections.filter((section) => {
    const fp = sectionChordFingerprint(section)
    if (!fp.replace(/\s|\|/g, '')) return true
    const key = `${section.type}:${fp}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
