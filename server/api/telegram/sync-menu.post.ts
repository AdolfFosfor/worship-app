import { isDevAuthAllowed } from '../../utils/devAuthGate'
import { telegramMiniAppUrl, telegramBotToken, hasTelegramBot } from '../../utils/telegramConfig'
import { syncTelegramMenuButtonForChat } from '../../utils/telegramMenuButton'
import { validateTelegramInitData } from '../../utils/telegramAuth'
import { readInitDataBody } from '../../utils/telegramLogin'

/**
 * Локализует Menu Button для чата пользователя по language_code из initData.
 * Вызывается при открытии Mini App (не только на /start).
 * Soft-fail: без чата с ботом Telegram отвечает "chat not found" — не 502.
 */
export default defineEventHandler(async (event) => {
  const initData = await readInitDataBody(event)
  const botToken = telegramBotToken()
  const allowDevMock = isDevAuthAllowed(useRuntimeConfig())

  if (!hasTelegramBot(botToken)) {
    if (allowDevMock) return { ok: true, skipped: true }
    throw createError({ statusCode: 503, statusMessage: 'Bot token is not configured' })
  }

  const user = validateTelegramInitData(initData, botToken, allowDevMock)

  // В личке chat_id === user.id
  const synced = await syncTelegramMenuButtonForChat({
    botToken,
    chatId: user.id,
    languageCode: user.language_code,
    webAppUrl: telegramMiniAppUrl(event),
  })

  if (!synced.ok) {
    console.error('[telegram/sync-menu]', synced.reason)
    return {
      ok: false,
      reason: synced.reason,
      languageCode: user.language_code ?? null,
    }
  }

  return {
    ok: true,
    buttonText: synced.buttonText,
    languageCode: user.language_code ?? null,
  }
})
