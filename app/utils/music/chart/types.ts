import { SECTION_LABELS, SECTION_TYPES, type SectionType } from '~~/shared/types'

/** UI-facing section types — no freeform «Секция». */
export const PICKABLE_SECTION_TYPES = SECTION_TYPES.filter((type) => type !== 'custom')

function sectionToken(type: string): SectionType {
  return (SECTION_TYPES as string[]).includes(type) ? (type as SectionType) : 'custom'
}

/** Solid accent for section marks / pills. */
export function sectionAccent(type: string): string {
  return `var(--chart-accent-${sectionToken(type)})`
}

/** Soft wash + accent tokens (defined in main.css). */
export function sectionStyle(type: string) {
  return {
    '--section-wash': `var(--chart-section-${sectionToken(type)})`,
    '--section-accent': sectionAccent(type),
  }
}

/** Auto label with per-type index: Verse 1, Chorus 2, … */
export function sectionAutoTitle(
  sections: Array<{ id: string; type: string }>,
  sectionId: string,
  labelForType?: (type: string) => string,
): string {
  const section = sections.find((s) => s.id === sectionId)
  if (!section) return labelForType?.('custom') ?? SECTION_LABELS.custom
  const label = labelForType?.(section.type) ?? SECTION_LABELS[sectionToken(section.type)]
  const same = sections.filter((s) => s.type === section.type)
  const index = same.findIndex((s) => s.id === sectionId) + 1
  return (
    same.length > 1 ||
    section.type === 'verse' ||
    section.type === 'prechorus' ||
    section.type === 'chorus'
  )
    ? `${label} ${index}`
    : label
}
