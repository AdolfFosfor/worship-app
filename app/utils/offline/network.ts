/** Браузер явно без сети. `onLine === true` ещё не гарантирует доступ к серверу. */
export function isBrowserOffline(): boolean {
  return import.meta.client && typeof navigator !== 'undefined' && navigator.onLine === false
}

export function isNetworkFailure(error: unknown): boolean {
  if (isBrowserOffline()) return true
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|offline|timeout|econn|enotfound/i.test(
    message,
  )
}
