import { requireAuthUser } from '../../utils/authUser'
import {
  findUserByEmail,
  findUserIdByTelegramId,
  isSyntheticTelegramEmail,
  mergeAuthUserInto,
  upsertTelegramAccount,
} from '../../utils/telegramAccounts'
import { telegramEmail } from '~~/shared/types/auth'
import { readTelegramLogin, syncTelegramAvatarSafely } from '../../utils/telegramLogin'

export default defineEventHandler(async (event) => {
  const { user, supabase } = await requireAuthUser(event)
  const { botToken, tgUser, password, metadata } = await readTelegramLogin(event)
  const telegramId = tgUser.id

  const mappedUserId = await findUserIdByTelegramId(supabase, telegramId)
  if (mappedUserId && mappedUserId !== user.id) {
    // Orphan / previous TG user owns this telegram_id — merge into current (email) account
    await mergeAuthUserInto(supabase, mappedUserId, user.id)
  } else {
    // Also check classic synthetic email user without mapping row
    const synthetic = await findUserByEmail(supabase, telegramEmail(telegramId))
    if (synthetic && synthetic.id !== user.id) {
      await mergeAuthUserInto(supabase, synthetic.id, user.id)
    }
  }

  const { data: updated, error } = await supabase.auth.admin.updateUserById(user.id, {
    password,
    user_metadata: {
      ...user.user_metadata,
      ...metadata,
    },
  })
  if (error || !updated.user) {
    throw createError({
      statusCode: 500,
      statusMessage: error?.message ?? 'Failed to link Telegram',
    })
  }

  await upsertTelegramAccount(supabase, telegramId, user.id)

  await syncTelegramAvatarSafely(supabase, botToken, tgUser, user.id)

  return {
    ok: true,
    telegramId,
    email: updated.user.email,
    isSyntheticEmail: isSyntheticTelegramEmail(updated.user.email),
  }
})
