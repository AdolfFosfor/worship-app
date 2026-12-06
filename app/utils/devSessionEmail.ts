/** LocalStorage key for last successful Dev Login email. */
export const DEV_EMAIL_KEY = 'worship-dev-email'

/**
 * Основной аккаунт для локального Dev Login (без Magic Link).
 * Используется только при `allowTelegramDevMock` вне Telegram.
 */
export const DEV_SESSION_EMAIL = 'adolffosfor@gmail.com'

export function readDevSessionEmail(): string {
  if (!import.meta.client) return DEV_SESSION_EMAIL
  try {
    const saved = localStorage.getItem(DEV_EMAIL_KEY)?.trim()
    if (saved) return saved
  } catch {
    /* private mode */
  }
  return DEV_SESSION_EMAIL
}

export function rememberDevSessionEmail(email: string) {
  if (!import.meta.client) return
  const trimmed = email.trim().toLowerCase()
  if (!trimmed) return
  try {
    localStorage.setItem(DEV_EMAIL_KEY, trimmed)
  } catch {
    /* private mode */
  }
}
