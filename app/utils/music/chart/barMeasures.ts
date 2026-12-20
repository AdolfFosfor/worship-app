import type { BarItem } from '~~/shared/types'

export type BarMeasureSlice = {
  key: string
  /** Внутренний `|` перед тактом; у первого такта его нет — там крайняя полоска. */
  leadPipe: BarItem | null
  items: BarItem[]
}

export function isBarPipeItem(item: BarItem): boolean {
  return item.kind === 'annotation' && item.text === '|'
}

/** Режем фразу по `|`, чтобы такт на сцене переносился целиком. */
export function splitBarMeasures(items: BarItem[]): BarMeasureSlice[] {
  const measures: BarMeasureSlice[] = []
  let leadPipe: BarItem | null = null
  let bucket: BarItem[] = []

  const flush = () => {
    measures.push({
      key: leadPipe?.id ?? bucket[0]?.id ?? `m${measures.length}`,
      leadPipe,
      items: bucket,
    })
    bucket = []
  }

  for (const item of items) {
    if (isBarPipeItem(item)) {
      flush()
      leadPipe = item
      continue
    }
    bucket.push(item)
  }
  flush()
  return measures
}
