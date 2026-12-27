import { localStore } from '~/utils/storage'

const FAVORITES_PREFIX = 'worship-chord-favorites:'

function storageKey(userId: string) {
  return `${FAVORITES_PREFIX}${userId || 'anon'}`
}

export function readFavoriteChords(userId: string): string[] {
  const parsed = localStore.getJson(storageKey(userId))
  return Array.isArray(parsed)
    ? parsed.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : []
}

export function toggleFavoriteChord(userId: string, symbol: string): string[] {
  const current = readFavoriteChords(userId)
  const trimmed = symbol.trim()
  if (!trimmed) return current
  const next = current.includes(trimmed)
    ? current.filter((c) => c !== trimmed)
    : [...current, trimmed]
  localStore.setJson(storageKey(userId), next)
  return next
}
