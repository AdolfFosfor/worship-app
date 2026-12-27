import type { H3Event } from 'h3'

/** Cloudflare Pages injects secrets at runtime — fall back to env. */
export function telegramBotToken(): string {
  return (useRuntimeConfig().telegramBotToken as string) || process.env.NUXT_TELEGRAM_BOT_TOKEN || ''
}

export function hasTelegramBot(token: string): boolean {
  return Boolean(token) && token !== 'dev-token'
}

export function telegramMiniAppUrl(event: H3Event): string {
  const configured =
    (useRuntimeConfig().telegramMiniAppUrl as string) || process.env.NUXT_TELEGRAM_MINI_APP_URL || ''
  return (configured.trim() || getRequestURL(event).origin).replace(/\/$/, '')
}
