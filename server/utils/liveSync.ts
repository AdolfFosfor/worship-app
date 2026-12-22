import type { SupabaseClient } from '@supabase/supabase-js'
import type { LiveEvent, LiveEventKind } from '../../shared/types/live'

function uniqueIds(ids: Array<string | null | undefined>): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))]
}

export async function readLiveStamp(
  client: SupabaseClient,
  userId: string,
): Promise<number> {
  const { data, error } = await client
    .from('user_live_stamps')
    .select('stamp')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw createError({
      statusCode: 500,
      statusMessage: error.message || 'Failed to read live stamp',
    })
  }

  return Number(data?.stamp ?? 0)
}

export async function liveActorName(
  client: SupabaseClient,
  userId: string,
): Promise<string> {
  const { data: member } = await client
    .from('workspace_members')
    .select('display_name')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const display = member?.display_name?.trim()
  if (display) return display

  const { data } = await client.auth.admin.getUserById(userId)
  const meta = data.user?.user_metadata ?? {}
  const first = typeof meta.first_name === 'string' ? meta.first_name.trim() : ''
  if (first) return first
  const username = typeof meta.username === 'string' ? meta.username.trim() : ''
  if (username) return username
  const displayName = typeof meta.display_name === 'string' ? meta.display_name.trim() : ''
  if (displayName) return displayName
  return 'Member'
}

export async function readLiveEvents(
  client: SupabaseClient,
  userId: string,
  afterEventId?: number,
): Promise<{ latestEventId: number; events: LiveEvent[] }> {
  const { data: latestRow, error: latestError } = await client
    .from('user_live_events')
    .select('id')
    .eq('user_id', userId)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestError) {
    throw createError({
      statusCode: 500,
      statusMessage: latestError.message || 'Failed to read live events',
    })
  }

  const latestEventId = Number(latestRow?.id ?? 0)
  if (afterEventId == null || !Number.isFinite(afterEventId)) {
    return { latestEventId, events: [] }
  }

  const { data, error } = await client
    .from('user_live_events')
    .select('id, actor_id, kind, entity_title, workspace_title')
    .eq('user_id', userId)
    .gt('id', afterEventId)
    .order('id', { ascending: true })
    .limit(8)

  if (error) {
    throw createError({
      statusCode: 500,
      statusMessage: error.message || 'Failed to read live events',
    })
  }

  const actorIds = uniqueIds((data ?? []).map((row) => row.actor_id as string | null))
  const names = new Map<string, string>()
  await Promise.all(
    actorIds.map(async (actorId) => {
      names.set(actorId, await liveActorName(client, actorId))
    }),
  )

  const events: LiveEvent[] = (data ?? []).map((row) => ({
    id: Number(row.id),
    kind: row.kind as LiveEventKind,
    actorName: row.actor_id ? (names.get(String(row.actor_id)) ?? 'Member') : 'Member',
    entityTitle: String(row.entity_title || ''),
    workspaceTitle: row.workspace_title ? String(row.workspace_title) : null,
  }))

  return { latestEventId, events }
}
