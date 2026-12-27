import { createServiceClient } from '../../utils/supabase'
import {
  findOrCreateTelegramUser,
  upsertTelegramAccount,
} from '../../utils/telegramAccounts'
import { telegramMiniAppUrl } from '../../utils/telegramConfig'
import { readTelegramLogin, syncTelegramAvatarSafely } from '../../utils/telegramLogin'
import { syncTelegramMenuButtonForChat } from '../../utils/telegramMenuButton'

export default defineEventHandler(async (event) => {
  const { botToken, tgUser, password, metadata } = await readTelegramLogin(event)
  const supabase = createServiceClient()

  const user = await findOrCreateTelegramUser(supabase, {
    telegramId: tgUser.id,
    password,
    metadata,
  })

  await upsertTelegramAccount(supabase, tgUser.id, user.id)

  await syncTelegramAvatarSafely(supabase, botToken, tgUser, user.id)

  if (botToken) {
    // Per-chat Menu Button — default BotFather (Main Mini App) API не локализует
    const menu = await syncTelegramMenuButtonForChat({
      botToken,
      chatId: tgUser.id,
      languageCode: tgUser.language_code,
      webAppUrl: telegramMiniAppUrl(event),
    })
    if (!menu.ok) {
      console.error('[menu] sync failed', menu.reason)
    }
  }

  const email = user.email
  if (!email) {
    throw createError({ statusCode: 500, statusMessage: 'User has no email' })
  }

  let signIn = await supabase.auth.signInWithPassword({ email, password })
  if (signIn.error?.code === 'invalid_credentials' || /invalid login credentials/i.test(signIn.error?.message ?? '')) {
    await supabase.auth.admin.updateUserById(user.id, { password })
    signIn = await supabase.auth.signInWithPassword({ email, password })
  }
  if (signIn.error || !signIn.data.session) {
    throw createError({
      statusCode: 401,
      statusMessage: signIn.error?.message ?? 'Failed to create session',
    })
  }

  return {
    access_token: signIn.data.session.access_token,
    refresh_token: signIn.data.session.refresh_token,
    user: signIn.data.user,
  }
})
