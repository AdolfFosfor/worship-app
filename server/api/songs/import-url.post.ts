import { resolveSiteImportTarget, type SiteImportErrorCode } from '~~/shared/songs/siteImport'
import { requireAuthUser } from '../../utils/authUser'
import { parseSiteSong } from '../../utils/songSiteImport'

const MAX_HTML = 3_000_000

function fail(statusCode: number, code: SiteImportErrorCode): never {
  throw createError({ statusCode, statusMessage: code, data: { code } })
}

async function fetchPage(url: string): Promise<string> {
  const signal = AbortSignal.timeout(10_000)
  let current = url
  for (let hop = 0; hop < 3; hop++) {
    let response: Response
    try {
      response = await fetch(current, {
        redirect: 'manual',
        signal,
        headers: { Accept: 'text/html' },
      })
    } catch {
      fail(502, 'fetch_failed')
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) fail(502, 'fetch_failed')
      const next = resolveSiteImportTarget(new URL(location, current).toString())
      if (!next.ok) fail(422, 'not_song')
      current = next.url
      continue
    }
    if (response.status === 404) fail(404, 'not_song')
    if (!response.ok) fail(502, 'fetch_failed')
    if (Number(response.headers.get('content-length') ?? 0) > MAX_HTML) fail(502, 'fetch_failed')
    try {
      const html = await response.text()
      if (html.length > MAX_HTML) fail(502, 'fetch_failed')
      return html
    } catch {
      fail(502, 'fetch_failed')
    }
  }
  fail(502, 'fetch_failed')
}

export default defineEventHandler(async (event) => {
  await requireAuthUser(event)
  const body = await readBody<{ url?: unknown }>(event)
  const target = resolveSiteImportTarget(typeof body?.url === 'string' ? body.url : '')
  if (!target.ok) fail(400, target.code)

  const html = await fetchPage(target.url)
  const song = parseSiteSong(target.source.id, html)
  if (!song) fail(422, 'empty')
  return song
})
