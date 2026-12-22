import type { LiveStampResponse } from '../../../shared/types/live'
import { requireAuthUser } from '../../utils/authUser'
import { readLiveEvents, readLiveStamp } from '../../utils/liveSync'

export default defineEventHandler(async (event): Promise<LiveStampResponse> => {
  const { user, supabase } = await requireAuthUser(event)
  const rawAfter = getQuery(event).afterEventId
  const afterEventId =
    rawAfter == null || rawAfter === ''
      ? undefined
      : Number(rawAfter)

  const [stamp, live] = await Promise.all([
    readLiveStamp(supabase, user.id),
    readLiveEvents(supabase, user.id, afterEventId),
  ])

  return {
    stamp,
    latestEventId: live.latestEventId,
    events: live.events,
  }
})
