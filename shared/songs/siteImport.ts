export type SiteImportId = 'synergy' | 'kgmusic' | 'resurse' | 'chordlines'

export type SiteImportSource = {
  id: SiteImportId
  name: string
  host: string
  path: RegExp
}

export const SITE_IMPORT_SOURCES: readonly SiteImportSource[] = [
  { id: 'synergy', name: 'Synergy Songs', host: 'synergy-songs.com', path: /^\/song\/\d+\/?$/ },
  { id: 'kgmusic', name: 'KG-Music', host: 'kg-music.club', path: /^\/(?:ua\/)?songs\/[^/]+\/?$/ },
  {
    id: 'resurse',
    name: 'Resurse Creștine',
    host: 'www.resursecrestine.ro',
    path: /^\/acorduri\/\d+(?:\/[^/]+)?\/?$/,
  },
  {
    id: 'chordlines',
    name: 'ChordLines',
    host: 'www.chordlines.com',
    path: /^\/(?!collections\/|chords-library\/|genres\/)[^/]+\/[^/]+\/?$/,
  },
]

export type SiteImportErrorCode =
  | 'invalid_url'
  | 'unsupported_site'
  | 'holychords'
  | 'not_song'
  | 'fetch_failed'
  | 'empty'

export type SiteImportResult = {
  source: SiteImportId
  title: string | null
  artist: string | null
  key: string | null
  sheet: string
}

export type SiteImportTarget =
  | { ok: true; source: SiteImportSource; url: string }
  | { ok: false; code: SiteImportErrorCode }

function bareHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '')
}

/** Принимает только ссылки на страницы песен из поддерживаемых сайтов. */
export function resolveSiteImportTarget(raw: string): SiteImportTarget {
  const value = raw.trim()
  if (!value || value.length > 1000) return { ok: false, code: 'invalid_url' }
  let parsed: URL
  try {
    parsed = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return { ok: false, code: 'invalid_url' }
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname.includes('.')) {
    return { ok: false, code: 'invalid_url' }
  }
  const host = bareHost(parsed.hostname)
  if (host === 'holychords.pro') return { ok: false, code: 'holychords' }
  const source = SITE_IMPORT_SOURCES.find((item) => bareHost(item.host) === host)
  if (!source) return { ok: false, code: 'unsupported_site' }
  if (!source.path.test(parsed.pathname)) return { ok: false, code: 'not_song' }
  return { ok: true, source, url: `https://${source.host}${parsed.pathname}` }
}
