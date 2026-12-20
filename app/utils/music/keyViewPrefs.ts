import { keysEqualPitch } from './keys'

const KEY_PREFIX = 'worship-song-key-view:'

export type KeyViewPrefs = {
  key: string
  /** Пользователь сам сдвинул степпер — не путать с автозаписью дефолта. */
  override: boolean
}

function legacyStorageKey(songId: string) {
  return `${KEY_PREFIX}${songId}`
}

function storageKey(songId: string, userId?: string | null) {
  const uid = userId?.trim()
  return uid ? `${KEY_PREFIX}${uid}:${songId}` : legacyStorageKey(songId)
}

function parsePrefs(raw: string | null): KeyViewPrefs | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const key = (parsed as { key?: unknown }).key
    if (typeof key !== 'string' || !key.trim()) return null
    return {
      key: key.trim(),
      override: (parsed as { override?: unknown }).override === true,
    }
  } catch {
    return null
  }
}

function readRaw(key: string): KeyViewPrefs | null {
  try {
    return parsePrefs(localStorage.getItem(key))
  } catch {
    return null
  }
}

export function readKeyViewPrefs(
  songId: string,
  userId?: string | null,
): KeyViewPrefs | null {
  if (!import.meta.client || !songId) return null
  const scoped = userId?.trim()
    ? readRaw(storageKey(songId, userId))
    : null
  if (scoped) return scoped
  return readRaw(legacyStorageKey(songId))
}

export function writeKeyViewPrefs(
  songId: string,
  prefs: { key: string },
  userId?: string | null,
) {
  if (!import.meta.client || !songId) return
  const key = prefs.key.trim()
  if (!key) return
  try {
    localStorage.setItem(
      storageKey(songId, userId),
      JSON.stringify({ key, override: true }),
    )
  } catch {
    // private mode / quota
  }
}

/** После смены key/capo в редакторе — сброс степпера на экране просмотра. */
export function clearKeyViewPrefs(songId: string, userId?: string | null) {
  if (!import.meta.client || !songId) return
  try {
    localStorage.removeItem(legacyStorageKey(songId))
    if (userId?.trim()) localStorage.removeItem(storageKey(songId, userId))
  } catch {
    // private mode
  }
}

/**
 * Личный выбор пользователя важнее `?key=` сет-листа.
 * Старые записи без override применяем в библиотеке как раньше;
 * из сет-листа — только если ключ отличается и от query, и от оригинала песни.
 */
export function resolveSongViewKey(opts: {
  songKey: string
  queryKey: string | null
  saved: KeyViewPrefs | null
}): string {
  const songKey = opts.songKey
  const queryKey = opts.queryKey?.trim() || null
  const saved = opts.saved
  if (saved?.override) return saved.key
  if (saved && !queryKey) return saved.key
  if (
    saved &&
    queryKey &&
    !keysEqualPitch(saved.key, queryKey) &&
    !keysEqualPitch(saved.key, songKey)
  ) {
    return saved.key
  }
  if (queryKey) return queryKey
  return songKey
}
