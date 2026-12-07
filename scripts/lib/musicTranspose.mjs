/** Chromatic / transpose helpers — mirror app/utils/music/{keys,transpose,capo}.ts */

export const CHROMATIC = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
]

const ENHARMONIC = {
  Db: 'C#',
  Eb: 'D#',
  Fb: 'E',
  Gb: 'F#',
  Ab: 'G#',
  Bb: 'A#',
  Cb: 'B',
  'E#': 'F',
  'B#': 'C',
}

const CHORD_TOKEN =
  /\b([A-G](?:#|b)?)((?:maj|min|dim|aug|sus|add|m|M|°|ø)?\d*(?:sus\d+|add\d+|maj\d+|m\d+|dim|aug)?)?(?:\/([A-G](?:#|b)?))?(?![A-Za-z])/g

function asciiRoot(root) {
  return root.replace(/♯/g, '#').replace(/♭/g, 'b')
}

export function normalizeRoot(root) {
  const cleaned = asciiRoot(root.trim())
  if (!cleaned) return 'C'
  const base = cleaned[0].toUpperCase() + cleaned.slice(1)
  return ENHARMONIC[base] ?? base
}

export function parseKey(key) {
  const trimmed = asciiRoot(key.trim())
  const minor = /m$/i.test(trimmed) && !/^maj/i.test(trimmed.slice(-3))
  const rootPart = minor ? trimmed.replace(/m$/i, '') : trimmed
  return { root: normalizeRoot(rootPart), minor }
}

export function semitoneIndex(root) {
  const n = normalizeRoot(root)
  const idx = CHROMATIC.indexOf(n)
  return idx >= 0 ? idx : 0
}

export function shiftRoot(root, semitones) {
  const idx = semitoneIndex(root)
  const next = (idx + semitones + 120) % 12
  return CHROMATIC[next]
}

export function transposeKeyLabel(key, semitones) {
  const { root, minor } = parseKey(key)
  const next = shiftRoot(root, semitones)
  return minor ? `${next}m` : next
}

export function soundingKey(shapeKey, capo) {
  const fret = Math.max(0, Math.min(11, Math.round(Number(capo) || 0)))
  return transposeKeyLabel(shapeKey, fret)
}

export function transposeChordSymbol(symbol, semitones) {
  if (!semitones) return symbol
  return symbol.replace(CHORD_TOKEN, (_full, root, quality, bass) => {
    const next = shiftRoot(root, semitones) + (quality ?? '')
    if (bass) return `${next}/${shiftRoot(bass, semitones)}`
    return next
  })
}

export function transposeText(text, semitones) {
  if (!text) return text ?? ''
  if (!semitones) return text
  return text.replace(CHORD_TOKEN, (full) => transposeChordSymbol(full, semitones))
}

export function transposeChart(chart, semitones) {
  if (!chart || !semitones) return chart
  const next = structuredClone(chart)
  for (const section of next.sections ?? []) {
    for (const bar of section.bars ?? []) {
      for (const item of bar.items ?? []) {
        if (item.kind === 'chord' && typeof item.symbol === 'string') {
          item.symbol = transposeChordSymbol(item.symbol, semitones)
        }
      }
    }
  }
  return next
}
