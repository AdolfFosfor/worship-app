import type { ChartSection, ChordChart, Json } from '~~/shared/types'
import { matchSectionHeader } from '../sectionHeaders'
import { createBar } from './factory'

function isChordChart(value: unknown): value is ChordChart {
  if (!value || typeof value !== 'object') return false
  const c = value as ChordChart
  return c.v === 1 && Array.isArray(c.sections) && typeof c.timeSignature === 'string'
}

/**
 * Legacy: Pre-Chorus was stored as type=custom with title "Pre-Chorus".
 * Promote known titles / aliases to the real section type.
 */
function coerceSectionType(section: ChartSection): ChartSection {
  if (section.type !== 'custom' || !section.title) return section
  const fromTitle = matchSectionHeader(section.title)
  if (!fromTitle || fromTitle.type === 'custom') return section
  return { id: section.id, type: fromTitle.type, bars: section.bars }
}

/**
 * Секция = одна фраза: все бывшие такты склеиваем в bars[0]
 * (такты внутри фразы — чипы `|`).
 */
function collapseSectionToSingleBar(section: ChartSection): ChartSection {
  if (section.bars.length === 1) return section
  if (section.bars.length === 0) return { ...section, bars: [createBar()] }
  return {
    ...section,
    bars: [{ ...section.bars[0]!, items: section.bars.flatMap((b) => b.items) }],
  }
}

/** Parse DB jsonb into a typed chart or null; remap legacy custom Pre-Chorus → prechorus. */
export function normalizeChordChart(value: Json | ChordChart | null | undefined): ChordChart | null {
  if (!isChordChart(value)) return null
  return {
    ...value,
    sections: value.sections.map((s) => collapseSectionToSingleBar(coerceSectionType(s))),
  }
}
