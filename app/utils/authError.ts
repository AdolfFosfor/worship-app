import { isStaleAuthSessionMessage } from '~~/shared/auth/sessionErrors'
import { appT } from '~/utils/errors'

type AuthErrorLike = {
  message?: string
  statusMessage?: string
  code?: string
  data?: { message?: string; statusMessage?: string }
}

function extractRaw(error: unknown): string {
  if (typeof error === 'string') return error.trim()
  if (error instanceof Error) return error.message || ''
  if (!error || typeof error !== 'object') return ''
  const obj = error as AuthErrorLike
  return (
    obj.data?.statusMessage
    || obj.data?.message
    || obj.statusMessage
    || obj.message
    || ''
  )
}

/** Human-readable auth / API error for toasts. */
export function authErrorMessage(error: unknown, fallbackKey = 'common.error'): string {
  const fallback = appT(fallbackKey)
  if (!error) return fallback

  const raw = extractRaw(error)
  if (isStaleAuthSessionMessage(raw)) return appT('auth.sessionExpired')
  if (typeof error === 'string') return raw ? error : fallback

  const text = raw || fallback
  const code = (error as AuthErrorLike).code
  if (code === 'over_email_send_rate_limit' || /rate.?limit/i.test(text)) {
    return appT('auth.rateLimit')
  }
  return text
}
