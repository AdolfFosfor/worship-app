import { getDocument, GlobalWorkerOptions, type TextItem } from 'pdfjs-dist'
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

let workerReady = false

function ensurePdfWorker() {
  if (workerReady || import.meta.server) return
  GlobalWorkerOptions.workerSrc = pdfWorkerSrc
  workerReady = true
}

type RawItem = { str: string; x: number; y: number; w: number; h: number }

/**
 * Holychords PDF = landscape 2 columns. Find the widest horizontal gap in X
 * and treat it as the column gutter (if large enough).
 */
function splitColumns(raw: RawItem[], pageWidth: number): RawItem[][] {
  if (raw.length < 8) return [raw]

  const xs = [...new Set(raw.map((r) => Math.round(r.x)))].sort((a, b) => a - b)
  let bestGap = 0
  let splitAt = pageWidth / 2
  for (let i = 1; i < xs.length; i++) {
    const gap = xs[i]! - xs[i - 1]!
    if (gap > bestGap) {
      bestGap = gap
      splitAt = (xs[i]! + xs[i - 1]!) / 2
    }
  }

  // Need a real gutter: ~12%+ of page width (Holychords ~154 on ~842)
  const minGap = Math.max(60, pageWidth * 0.1)
  if (bestGap < minGap) return [raw]

  const left = raw.filter((r) => r.x < splitAt)
  const right = raw.filter((r) => r.x >= splitAt)
  // Both sides should have meaningful content
  if (left.length < 4 || right.length < 4) return [raw]
  return [left, right]
}

function isPrintChrome(line: string): boolean {
  const t = line.trim()
  if (!t) return true
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}/.test(t)) return true
  if (/^https?:\/\//i.test(t)) return true
  if (/holychords\.pro/i.test(t) && t.length > 40) return true
  if (/^\d+\/\d+$/.test(t)) return true
  if (/^HOLY\s*CHORDS/i.test(t)) return true
  return false
}

export type PdfLayoutPart = RawItem

export type PdfLayoutLine = {
  y: number
  page: number
  column: number
  parts: PdfLayoutPart[]
}

/** Две колонки — только если между ними действительно пустая полоса. */
function splitLayoutColumns(raw: RawItem[], pageWidth: number): RawItem[][] {
  const columns = splitColumns(raw, pageWidth)
  if (columns.length < 2) return columns
  const [left, right] = columns as [RawItem[], RawItem[]]
  const rightStart = Math.min(...right.map((r) => r.x))
  const crossing = left.filter((r) => r.x + r.w > rightStart + 2)
  if (crossing.length > Math.max(2, left.length * 0.05)) return [raw]
  return columns
}

/** Строки PDF с координатами фрагментов — чтобы сохранить позицию аккордов. */
export async function extractPdfLayoutLines(file: File | ArrayBuffer): Promise<PdfLayoutLine[]> {
  ensurePdfWorker()
  const data = file instanceof File ? await file.arrayBuffer() : file
  const pdf = await getDocument({ data, useSystemFonts: true }).promise
  const lines: PdfLayoutLine[] = []

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum)
    const viewport = page.getViewport({ scale: 1 })
    const content = await page.getTextContent()
    const raw: RawItem[] = content.items
      .filter((item): item is TextItem => 'str' in item && Boolean(item.str))
      .map((item) => {
        const [a, b, c, d, e, f] = item.transform as number[]
        const scale = Math.hypot(c ?? 0, d ?? 0) || Math.hypot(a ?? 0, b ?? 0)
        const h = scale || item.height || 10
        const w = item.width > 0 ? item.width : Math.max(item.str.length * h * 0.5, h * 0.35)
        return { str: item.str, x: e ?? 0, y: f ?? 0, w, h }
      })
      .filter((item) => item.str.trim().length > 0)

    splitLayoutColumns(raw, viewport.width).forEach((colItems, columnIndex) => {
      if (!colItems.length) return
      const heights = colItems.map((r) => r.h).sort((x, y) => x - y)
      const medianH = heights[Math.floor(heights.length / 2)] ?? 10
      const tolerance = Math.max(2.2, medianH * 0.3)
      const sorted = [...colItems].sort((p, q) => q.y - p.y || p.x - q.x)
      const groups: PdfLayoutLine[] = []
      for (const item of sorted) {
        const group = groups[groups.length - 1]
        if (group && Math.abs(group.y - item.y) <= tolerance) {
          group.parts.push(item)
        } else {
          groups.push({ y: item.y, page: pageNum, column: columnIndex, parts: [item] })
        }
      }
      for (const group of groups) {
        group.parts.sort((p, q) => p.x - q.x)
        const text = group.parts.map((p) => p.str).join(' ')
        if (isPrintChrome(text)) continue
        lines.push(group)
      }
    })
  }

  return lines
}
