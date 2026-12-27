import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isDevAuthAllowed } from './devAuthGate'
import { validateTelegramInitData, type TelegramWebAppUser } from './telegramAuth'
import { syncTelegramAvatar } from './telegramAvatar'
import { telegramPassword } from './telegramPassword'

export async function readInitDataBody(event: H3Event): Promise<string> {
  const body = await readBody<{ initData?: string }>(event)
  const initData = body?.initData?.trim()
  if (!initData) {
    throw createError({ statusCode: 400, statusMessage: 'initData is required' })
  }
  return initData
}

/** Проверенный Telegram-пользователь и данные для его Supabase-аккаунта. */
export async function readTelegramLogin(event: H3Event) {
  const initData = await readInitDataBody(event)
  const config = useRuntimeConfig()
  const botToken = config.telegramBotToken as string
  const allowDevMock = isDevAuthAllowed(config)

  if (!botToken && !allowDevMock) {
    throw createError({
      statusCode: 500,
      statusMessage: 'NUXT_TELEGRAM_BOT_TOKEN is not configured',
    })
  }

  const secret = botToken || 'dev-token'
  const tgUser = validateTelegramInitData(initData, secret, allowDevMock)

  return {
    botToken,
    tgUser,
    password: telegramPassword(tgUser.id, secret),
    metadata: {
      telegram_id: tgUser.id,
      first_name: tgUser.first_name,
      last_name: tgUser.last_name ?? null,
      username: tgUser.username ?? null,
      language_code: tgUser.language_code ?? null,
    },
  }
}

/** photo_url из initData почти никогда нет — подтягиваем через Bot API → Storage. */
export async function syncTelegramAvatarSafely(
  supabase: SupabaseClient,
  botToken: string,
  tgUser: TelegramWebAppUser,
  userId: string,
) {
  if (!botToken) return
  try {
    await syncTelegramAvatar(supabase, {
      botToken,
      telegramId: tgUser.id,
      userId,
      initPhotoUrl: tgUser.photo_url,
    })
  } catch (e) {
    console.error('[avatar] sync failed', e)
  }
}
