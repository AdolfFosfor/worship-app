import { localStore } from '~/utils/storage'
import { keysEqualPitch } from './keys'

const KEY_PREFIX = 'worship-song-key-view:'

type KeyViewPrefs = {
  key: string
  /** Пользователь сам сдвинул степпер — не путать с автозаписью дефолта. */
  override: boolean
}

function storageKey(songId: string, userId?: string | null) {
  const uid = userId?.trim()
  return uid ? `${KEY_PREFIX}${uid}:${songId}` : `${KEY_PREFIX}${songId}`
}

function readRaw(storage: string): KeyViewPrefs | null {
  const parsed = localStore.getJson(storage)
  if (!parsed || typeof parsed !== 'object') return null
  const { key, override } = parsed as { key?: unknown; override?: unknown }
  if (typeof key !== 'string' || !key.trim()) return null
  return { key: key.trim(), override: override === true }
}

export function readKeyViewPrefs(
  songId: string,
  userId?: string | null,
): KeyViewPrefs | null {
  if (!songId) return null
  const scoped = userId?.trim() ? readRaw(storageKey(songId, userId)) : null
  return scoped ?? readRaw(storageKey(songId))
}

export function writeKeyViewPrefs(songId: string, key: string, userId?: string | null) {
  const value = key.trim()
  if (!songId || !value) return
  localStore.setJson(storageKey(songId, userId), { key: value, override: true })
}

/** После смены key/capo в редакторе — сброс степпера на экране просмотра. */
export function clearKeyViewPrefs(songId: string, userId?: string | null) {
  if (!songId) return
  localStore.remove(storageKey(songId))
  if (userId?.trim()) localStore.remove(storageKey(songId, userId))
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
  const { songKey, saved } = opts
  const queryKey = opts.queryKey?.trim() || null
  if (saved) {
    if (saved.override || !queryKey) return saved.key
    if (!keysEqualPitch(saved.key, queryKey) && !keysEqualPitch(saved.key, songKey)) {
      return saved.key
    }
  }
  return queryKey ?? songKey
}
