/**
 * Auth identity used across Web (magic link) and Telegram Mini App.
 */
export interface AuthUser {
  id: string
  email?: string | null
  /** Pending email change (confirmation not finished). */
  pendingEmail?: string | null
  /** Preferred display name (overrides Telegram first/last). */
  displayName?: string | null
  firstName?: string | null
  lastName?: string | null
  username?: string | null
  telegramId?: number | null
  languageCode?: string | null
  /** Public avatar URL (Supabase Storage), synced from Telegram. */
  photoUrl?: string | null
  /** True when email is a real inbox (not tg_*@telegram.local). */
  hasRealEmail?: boolean
}

export function isSyntheticTelegramEmail(email: string | null | undefined): boolean {
  return Boolean(email?.toLowerCase().endsWith('@telegram.local'))
}

export function telegramEmail(telegramId: number): string {
  return `tg_${telegramId}@telegram.local`
}
