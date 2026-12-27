import type {
  BarItem,
  ChartBar,
  ChartSection,
  ChordChart,
  SectionType,
} from '~~/shared/types'
import {
  cloneBarItem,
  cloneChart,
  cloneSection,
  createBar,
  createSection,
} from './factory'

export type ItemPath = { sectionId: string; barId: string; itemId: string }
type ItemSlot = { sectionId: string; barId: string; index: number }

export function findSection(chart: ChordChart, sectionId: string): ChartSection | null {
  return chart.sections.find((s) => s.id === sectionId) ?? null
}

export function findBar(chart: ChordChart, sectionId: string, barId: string): ChartBar | null {
  return findSection(chart, sectionId)?.bars.find((b) => b.id === barId) ?? null
}

function clampIndex(index: number, length: number) {
  return Math.max(0, Math.min(index, length))
}

export function withChart(chart: ChordChart, mutate: (draft: ChordChart) => void): ChordChart {
  const draft = cloneChart(chart)
  mutate(draft)
  return draft
}

export function addSection(chart: ChordChart, type: SectionType): ChordChart {
  return withChart(chart, (d) => {
    d.sections.push(createSection(type))
  })
}

export function removeSection(chart: ChordChart, sectionId: string): ChordChart {
  return withChart(chart, (d) => {
    d.sections = d.sections.filter((s) => s.id !== sectionId)
  })
}

/** Вставить копию секции сразу после оригинала. */
export function duplicateSection(chart: ChordChart, sectionId: string): ChordChart {
  return withChart(chart, (d) => {
    const idx = d.sections.findIndex((s) => s.id === sectionId)
    const source = d.sections[idx]
    if (!source) return
    d.sections.splice(idx + 1, 0, cloneSection(source))
  })
}

/** Порядок секций по id (Sortable / DnD). */
export function reorderSections(
  chart: ChordChart,
  orderedIds: string[],
): ChordChart {
  return withChart(chart, (d) => {
    if (orderedIds.length !== d.sections.length) return
    const byId = new Map(d.sections.map((s) => [s.id, s]))
    const next: ChartSection[] = []
    for (const id of orderedIds) {
      const sec = byId.get(id)
      if (!sec) return
      next.push(sec)
    }
    d.sections = next
  })
}

export function setSectionType(chart: ChordChart, sectionId: string, type: SectionType): ChordChart {
  return withChart(chart, (d) => {
    const s = findSection(d, sectionId)
    if (!s) return
    s.type = type
    // Titles are auto-generated from type — drop custom label on retype.
    delete s.title
  })
}

export function addBar(chart: ChordChart, sectionId: string): ChordChart {
  return withChart(chart, (d) => {
    findSection(d, sectionId)?.bars.push(createBar())
  })
}

/**
 * После ухода с секции: одна фраза на секцию.
 * Пустые «лишние» такты больше не заводим — склеиваем в bars[0].
 */
export function pruneEmptyBars(chart: ChordChart, sectionId: string): ChordChart {
  return withChart(chart, (d) => {
    const s = findSection(d, sectionId)
    if (!s) return
    if (s.bars.length === 0) {
      s.bars = [createBar()]
      return
    }
    if (s.bars.length === 1) return
    const first = s.bars[0]!
    first.items = s.bars.flatMap((b) => b.items)
    s.bars = [first]
  })
}

export function insertItem(
  chart: ChordChart,
  sectionId: string,
  barId: string,
  item: BarItem,
  index: number,
): ChordChart {
  return withChart(chart, (d) => {
    const b = findBar(d, sectionId, barId)
    if (!b) return
    b.items.splice(index < 0 ? b.items.length : index, 0, item)
  })
}

export function removeItem(
  chart: ChordChart,
  sectionId: string,
  barId: string,
  itemId: string,
): ChordChart {
  return withChart(chart, (d) => {
    const b = findBar(d, sectionId, barId)
    if (!b) return
    b.items = b.items.filter((i) => i.id !== itemId)
  })
}

/** Заменить чип на месте (новый id). */
export function replaceItem(
  chart: ChordChart,
  sectionId: string,
  barId: string,
  itemId: string,
  item: BarItem,
): ChordChart {
  return withChart(chart, (d) => {
    const b = findBar(d, sectionId, barId)
    if (!b) return
    const idx = b.items.findIndex((i) => i.id === itemId)
    if (idx < 0) return
    b.items[idx] = item
  })
}

export function moveItem(chart: ChordChart, from: ItemPath, to: ItemSlot): ChordChart {
  return withChart(chart, (d) => {
    const fromBar = findBar(d, from.sectionId, from.barId)
    const toBar = findBar(d, to.sectionId, to.barId)
    if (!fromBar || !toBar) return
    const itemIdx = fromBar.items.findIndex((i) => i.id === from.itemId)
    if (itemIdx < 0) return
    const [item] = fromBar.items.splice(itemIdx, 1)

    const insertAt = fromBar === toBar && itemIdx < to.index ? to.index - 1 : to.index
    toBar.items.splice(clampIndex(insertAt, toBar.items.length), 0, item!)
  })
}

/** Вставить копию чипа (оригинал на месте). */
export function duplicateItem(chart: ChordChart, from: ItemPath, to: ItemSlot): ChordChart {
  return withChart(chart, (d) => {
    const source = findBar(d, from.sectionId, from.barId)?.items.find((i) => i.id === from.itemId)
    const toBar = findBar(d, to.sectionId, to.barId)
    if (!source || !toBar) return
    toBar.items.splice(clampIndex(to.index, toBar.items.length), 0, cloneBarItem(source))
  })
}

export function swapItems(chart: ChordChart, a: ItemPath, b: ItemPath): ChordChart {
  if (a.itemId === b.itemId) return chart
  return withChart(chart, (d) => {
    const barA = findBar(d, a.sectionId, a.barId)
    const barB = findBar(d, b.sectionId, b.barId)
    if (!barA || !barB) return
    const idxA = barA.items.findIndex((i) => i.id === a.itemId)
    const idxB = barB.items.findIndex((i) => i.id === b.itemId)
    if (idxA < 0 || idxB < 0) return
    const itemA = barA.items[idxA]!
    barA.items[idxA] = barB.items[idxB]!
    barB.items[idxB] = itemA
  })
}
