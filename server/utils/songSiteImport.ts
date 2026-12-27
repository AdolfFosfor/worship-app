import type { SiteImportId, SiteImportResult } from '~~/shared/songs/siteImport'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  rsquo: '’',
  lsquo: '‘',
  hellip: '…',
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const num = code[1]?.toLowerCase() === 'x'
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10)
      return Number.isFinite(num) && num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : whole
    }
    return ENTITIES[code.toLowerCase()] ?? whole
  })
}

function plainText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
}

function label(html: string | undefined): string | null {
  if (!html) return null
  const text = plainText(html).replace(/\s+/g, ' ').trim()
  return text || null
}

function attr(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`))
  return match ? decodeEntities(match[1]!) : null
}

function header(name: string): string {
  const clean = name.trim().replace(/:+$/, '')
  return clean ? `${clean}:` : ''
}

function cleanSheet(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, '    ')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '')
}

type JsonLd = Record<string, unknown>

function jsonLdNodes(html: string): JsonLd[] {
  const nodes: JsonLd[] = []
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    if (!value || typeof value !== 'object') return
    const node = value as JsonLd
    nodes.push(node)
    for (const key of ['@graph', 'recordingOf', 'recordedAs']) visit(node[key])
  }
  for (const match of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      visit(JSON.parse(match[1]!))
    } catch {
      // Битый JSON-LD не мешает разбору разметки
    }
  }
  return nodes
}

function jsonLdMeta(html: string) {
  const nodes = jsonLdNodes(html)
  const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null)
  const composition = nodes.find((n) => n['@type'] === 'MusicComposition')
  const recording = nodes.find((n) => n['@type'] === 'MusicRecording')
  const artistRaw = recording?.byArtist ?? composition?.composer
  const artist = (Array.isArray(artistRaw) ? artistRaw[0] : artistRaw) as JsonLd | undefined
  return {
    title: str(composition?.name) ?? str(recording?.name),
    artist: str(artist?.name),
    key: str(composition?.musicalKey) ?? str(recording?.musicalKey),
  }
}

/** ChordPro: аккорды в [скобках] переносятся строкой над словами. */
function chordProToSheet(body: string): string {
  const out: string[] = []
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const directive = raw.trim().match(/^\{([\w-]+)\s*(?::\s*(.*))?\}$/)
    if (directive) {
      const name = directive[1]!.toLowerCase()
      const value = directive[2]?.trim() ?? ''
      if (value && /^(?:c|ci|cb|comment\w*|start_of_\w+|so[vcb])$/.test(name)) out.push(header(value))
      continue
    }
    if (!/\[[^\]]+\]/.test(raw)) {
      out.push(raw.trim())
      continue
    }
    const line = raw.trimStart()
    let lyrics = ''
    let chords = ''
    let cursor = 0
    for (const match of line.matchAll(/\[([^\]]+)\]/g)) {
      lyrics += line.slice(cursor, match.index)
      cursor = match.index + match[0].length
      const chord = match[1]!.trim()
      if (!chord) continue
      const column = chords ? Math.max(lyrics.length, chords.length + 1) : lyrics.length
      chords += ' '.repeat(column - chords.length) + chord
    }
    lyrics += line.slice(cursor)
    if (chords) out.push(chords)
    if (lyrics.trim()) out.push(lyrics)
  }
  return out.join('\n')
}

type Parsed = Omit<SiteImportResult, 'source'>

function parseSynergy(html: string): Parsed | null {
  const tag = html.match(/<div[^>]*\sid="sheet"[^>]*>/)?.[0]
  const body = tag ? attr(tag, 'data-body') : null
  if (!tag || !body) return null
  return {
    title: label(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]),
    artist: label(html.match(/<a[^>]*class="artist-link"[^>]*>([\s\S]*?)<\/a>/)?.[1]),
    key: attr(tag, 'data-okey') || null,
    sheet: chordProToSheet(body),
  }
}

function decodeUri(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function parseKgMusic(html: string): Parsed | null {
  const starts = [...html.matchAll(/<div[^>]*\sdata-kg-sec="(\d+)"/g)]
  if (!starts.length) return null
  const sections: string[] = []
  const seen = new Set<string>()
  starts.forEach((start, index) => {
    const id = start[1]!
    // Мобильная копия листа повторяет те же секции
    if (seen.has(id)) return
    seen.add(id)
    const chunk = html.slice(start.index, starts[index + 1]?.index ?? html.length)
    const name = label(chunk.match(/data-act="sec\.toggle"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/)?.[1])
    const lines = [...chunk.matchAll(/<div\s+data-[ct]="([^"]*)"/g)].map((m) =>
      decodeUri(decodeEntities(m[1]!)),
    )
    const body = cleanSheet(lines.join('\n'))
    if (!body) return
    sections.push(name ? `${header(name)}\n${body}` : body)
  })
  const meta = jsonLdMeta(html)
  return {
    title: meta.title ?? label(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]),
    artist: meta.artist,
    key: meta.key ?? html.match(/\sdata-key="([^"]+)"/)?.[1] ?? null,
    sheet: sections.join('\n\n'),
  }
}

function jsString(html: string, key: string): string | null {
  const match = html.match(new RegExp(`${key}:\\s*("(?:[^"\\\\]|\\\\.)*")`))
  if (!match) return null
  try {
    return JSON.parse(match[1]!) as string
  } catch {
    return null
  }
}

function parseResurse(html: string): Parsed | null {
  const start = html.search(/songDetails\s*=\s*\{/)
  if (start < 0) return null
  const details = html.slice(start)
  const content = jsString(details, 'songContent')
  if (!content) return null
  const artist = html.match(/<a[^>]*href="[^"]*\/acorduri\/index-autori\/[^/"]+"[^>]*>([\s\S]*?)<\/a>/)?.[1]
  return {
    title: jsString(details, 'songName')?.trim() || null,
    artist: label(artist),
    key: null,
    sheet: plainText(content),
  }
}

function parseChordLines(html: string): Parsed | null {
  const body = html.match(/<pre[^>]*\sid="core"[^>]*>([\s\S]*?)<\/pre>/)?.[1]
  if (!body) return null
  const meta = jsonLdMeta(html)
  return {
    title: meta.title ?? label(html.match(/<span[^>]*data-song-title[^>]*>([\s\S]*?)<\/span>/)?.[1]),
    artist: meta.artist,
    key: meta.key,
    sheet: plainText(body),
  }
}

const PARSERS: Record<SiteImportId, (html: string) => Parsed | null> = {
  synergy: parseSynergy,
  kgmusic: parseKgMusic,
  resurse: parseResurse,
  chordlines: parseChordLines,
}

export function parseSiteSong(source: SiteImportId, html: string): SiteImportResult | null {
  const parsed = PARSERS[source](html)
  if (!parsed) return null
  const sheet = cleanSheet(parsed.sheet)
  if (!sheet) return null
  return { source, ...parsed, sheet }
}
