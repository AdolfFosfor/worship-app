import { createHmac, timingSafeEqual } from 'node:crypto'
import { DEV_MOCK_HASH } from '~~/shared/devMock'

const MAX_AGE_SEC = 86400

export interface TelegramWebAppUser {
  id: number
  first_name: string
  last_name?: string
  username?: string
  language_code?: string
  is_premium?: boolean
  /** Rare: only for Mini Apps from attachment menu. */
  photo_url?: string
}

function unauthorized(statusMessage: string) {
  return createError({ statusCode: 401, statusMessage })
}

function buildDataCheckString(params: URLSearchParams): string {
  return [...params.keys()]
    .filter((key) => key !== 'hash')
    .sort()
    .map((key) => `${key}=${params.get(key)}`)
    .join('\n')
}

/**
 * Validates Telegram Mini App initData per Bot API.
 * Dev mock hash is accepted only when `allowDevMock` is true.
 */
export function validateTelegramInitData(initDataRaw: string, botToken: string, allowDevMock: boolean): TelegramWebAppUser {
  const params = new URLSearchParams(initDataRaw)
  const hash = params.get('hash')
  const userRaw = params.get('user')
  const authDateRaw = params.get('auth_date')
  if (!hash || !userRaw || !authDateRaw) throw unauthorized('Invalid Telegram init data')

  const isDevMock = allowDevMock && hash === DEV_MOCK_HASH
  if (!isDevMock) {
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest()
    const a = createHmac('sha256', secretKey).update(buildDataCheckString(params)).digest()
    const b = Buffer.from(hash, 'hex')
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw unauthorized('Telegram init data hash mismatch')
  }

  const authDate = Number(authDateRaw)
  if (!Number.isFinite(authDate)) throw unauthorized('Invalid auth_date')
  if (!isDevMock && Math.floor(Date.now() / 1000) - authDate > MAX_AGE_SEC) {
    throw unauthorized('Telegram init data expired')
  }

  let user: TelegramWebAppUser
  try {
    user = JSON.parse(userRaw) as TelegramWebAppUser
  } catch {
    throw unauthorized('Invalid Telegram user payload')
  }
  if (!user?.id || !user.first_name) throw unauthorized('Incomplete Telegram user')
  return user
}
