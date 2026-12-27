import { isDevAuthAllowed } from '../../../utils/devAuthGate'
import { notifySetlistPublished, requireLeaderSetlist } from '../../../utils/setlistPublishNotify'

/** Dev-only: re-send setlist published Telegram DMs without changing status. */
export default defineEventHandler(async (event) => {
  if (!isDevAuthAllowed(useRuntimeConfig())) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const { user, supabase, setlist } = await requireLeaderSetlist(
    event,
    'Only leaders can notify setlists',
  )

  const { notified, failed } = await notifySetlistPublished({
    event,
    supabase,
    setlist,
    fallbackLanguageCode:
      (user.user_metadata?.language_code as string | undefined) ?? null,
    logPrefix: '[setlists/notify-resend]',
  })

  return {
    resent: true,
    id: setlist.id,
    status: setlist.status,
    notified,
    failed,
  }
})
