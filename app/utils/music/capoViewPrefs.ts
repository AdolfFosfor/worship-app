import { clampCapo } from './capo'

const KEY_PREFIX = 'worship-song-capo-view:'

export type CapoViewPrefs = {
  open: boolean
  capo: number
}

function storageKey(songId: string) {
  return `${KEY_PREFIX}${songId}`
}

export function readCapoViewPrefs(songId: string): CapoViewPrefs | null {
  if (!import.meta.client || !songId) return null
  try {
    const raw = localStorage.getItem(storageKey(songId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const open = (parsed as { open?: unknown }).open
    const capo = (parsed as { capo?: unknown }).capo
    if (typeof open !== 'boolean') return null
    return { open, capo: clampCapo(capo) }
  } catch {
    return null
  }
}

export function writeCapoViewPrefs(songId: string, prefs: CapoViewPrefs) {
  if (!import.meta.client || !songId) return
  try {
    localStorage.setItem(
      storageKey(songId),
      JSON.stringify({ open: prefs.open, capo: clampCapo(prefs.capo) }),
    )
  } catch {
    // private mode / quota
  }
}
