const KEY_PREFIX = 'worship-song-key-view:'

export type KeyViewPrefs = {
  key: string
}

function storageKey(songId: string) {
  return `${KEY_PREFIX}${songId}`
}

export function readKeyViewPrefs(songId: string): KeyViewPrefs | null {
  if (!import.meta.client || !songId) return null
  try {
    const raw = localStorage.getItem(storageKey(songId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const key = (parsed as { key?: unknown }).key
    if (typeof key !== 'string' || !key.trim()) return null
    return { key: key.trim() }
  } catch {
    return null
  }
}

export function writeKeyViewPrefs(songId: string, prefs: KeyViewPrefs) {
  if (!import.meta.client || !songId) return
  try {
    localStorage.setItem(
      storageKey(songId),
      JSON.stringify({ key: prefs.key.trim() }),
    )
  } catch {
    // private mode / quota
  }
}

/** После смены key/capo в редакторе — сброс степпера/капо на экране просмотра. */
export function clearKeyViewPrefs(songId: string) {
  if (!import.meta.client || !songId) return
  try {
    localStorage.removeItem(storageKey(songId))
  } catch {
    // private mode
  }
}
