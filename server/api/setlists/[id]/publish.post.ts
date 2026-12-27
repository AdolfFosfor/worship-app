import { notifySetlistPublished, requireLeaderSetlist } from '../../../utils/setlistPublishNotify'

export default defineEventHandler(async (event) => {
  const { user, supabase, setlist: row } = await requireLeaderSetlist(
    event,
    'Only leaders can publish setlists',
  )
  const setlistId = row.id

  if (row.status === 'published') {
    throw createError({ statusCode: 409, statusMessage: 'Already published' })
  }

  const nowIso = new Date().toISOString()
  const { data: published, error: publishError } = await supabase
    .from('setlists')
    .update({
      status: 'published',
      published_at: nowIso,
      published_by: user.id,
    })
    .eq('id', setlistId)
    .eq('status', 'draft')
    .select('id, status, published_at, published_by')
    .maybeSingle()

  if (publishError) {
    throw createError({
      statusCode: 500,
      statusMessage: publishError.message || 'Publish failed',
    })
  }
  if (!published) {
    throw createError({ statusCode: 409, statusMessage: 'Already published' })
  }

  const { notified, failed } = await notifySetlistPublished({
    event,
    supabase,
    setlist: row,
    fallbackLanguageCode:
      (user.user_metadata?.language_code as string | undefined) ?? null,
    logPrefix: '[setlists/publish]',
  })

  return {
    published: true,
    id: setlistId,
    status: 'published' as const,
    publishedAt: published.published_at as string,
    publishedBy: published.published_by as string,
    notified,
    failed,
  }
})
