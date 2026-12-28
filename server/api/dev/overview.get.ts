import type { SupabaseClient, User } from '@supabase/supabase-js'
import { OWNER_DEV_MOCK_USER } from '~~/shared/devMock'
import { isSyntheticTelegramEmail } from '~~/shared/types/auth'
import type { DbSetlist, DbSong, DbWorkspace, DbWorkspaceMember, MemberRole } from '~~/shared/types'
import type { DevAdminMember, DevAdminOverview, DevAdminTeam, DevAdminUser } from '~~/shared/types/devAdmin'
import { requireAuthUser } from '../../utils/authUser'
import { findUserIdByTelegramId } from '../../utils/telegramAccounts'

const PAGE = 1000

const ROLE_ORDER: Record<MemberRole, number> = { administrator: 0, worship_leader: 1, musician: 2 }

type SongRow = Pick<DbSong, 'workspace_id' | 'created_by' | 'updated_at'>
type SetlistRow = Pick<DbSetlist, 'workspace_id' | 'created_by' | 'updated_at' | 'status' | 'service_date'>
type TelegramRow = { telegram_id: number; user_id: string }

async function readAll<T>(supabase: SupabaseClient, table: string, columns: string, order = 'id'): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select(columns)
      .order(order)
      .range(from, from + PAGE - 1)
    if (error) throw createError({ statusCode: 500, statusMessage: error.message })
    const page = (data ?? []) as unknown as T[]
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

async function readAllUsers(supabase: SupabaseClient): Promise<User[]> {
  const users: User[] = []
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PAGE })
    if (error) throw createError({ statusCode: 500, statusMessage: error.message })
    users.push(...data.users)
    if (data.users.length < PAGE) return users
  }
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function countBy(ids: (string | null)[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const id of ids) if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  return counts
}

function later(a: string, b: string): string {
  return Date.parse(b) > Date.parse(a) ? b : a
}

/** Dev-only сводка по всем пользователям и командам — только владельцу приложения. */
export default defineEventHandler(async (event): Promise<DevAdminOverview> => {
  if (!import.meta.dev) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const { user, supabase } = await requireAuthUser(event)
  const ownerId = await findUserIdByTelegramId(supabase, OWNER_DEV_MOCK_USER.id)
  if (!ownerId || ownerId !== user.id) throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const [authUsers, workspaces, members, telegram, songs, setlists] = await Promise.all([
    readAllUsers(supabase),
    readAll<DbWorkspace>(supabase, 'workspaces', 'id,name,invite_code,baktisht_style,created_by,created_at,updated_at'),
    readAll<DbWorkspaceMember>(
      supabase,
      'workspace_members',
      'id,workspace_id,user_id,role,role_title,display_name,avatar_url,created_at',
    ),
    readAll<TelegramRow>(supabase, 'telegram_accounts', 'telegram_id,user_id', 'telegram_id'),
    readAll<SongRow>(supabase, 'songs', 'workspace_id,created_by,updated_at'),
    readAll<SetlistRow>(supabase, 'setlists', 'workspace_id,created_by,updated_at,status,service_date'),
  ])

  const telegramByUser = new Map(telegram.map((row) => [row.user_id, Number(row.telegram_id)]))
  const memberByUser = new Map<string, DbWorkspaceMember>()
  for (const member of members) {
    const prev = memberByUser.get(member.user_id)
    if (!prev || (!prev.display_name && member.display_name)) memberByUser.set(member.user_id, member)
  }
  const songsByUser = countBy(songs.map((row) => row.created_by))
  const setlistsByUser = countBy(setlists.map((row) => row.created_by))

  const users = authUsers.map((authUser): DevAdminUser => {
    const meta = authUser.user_metadata ?? {}
    const member = memberByUser.get(authUser.id)
    const email = authUser.email && !isSyntheticTelegramEmail(authUser.email) ? authUser.email : null
    const username = text(meta.username)
    const fullName = text([text(meta.first_name), text(meta.last_name)].filter(Boolean).join(' '))
    return {
      id: authUser.id,
      name: text(meta.display_name) ?? text(member?.display_name) ?? fullName ?? username ?? email,
      username,
      telegramId: telegramByUser.get(authUser.id) ?? null,
      email,
      avatarUrl: text(meta.photo_url) ?? text(member?.avatar_url),
      languageCode: text(meta.language_code),
      createdAt: authUser.created_at,
      lastSignInAt: authUser.last_sign_in_at ?? null,
      songsCreated: songsByUser.get(authUser.id) ?? 0,
      setlistsCreated: setlistsByUser.get(authUser.id) ?? 0,
    }
  })

  const teamsById = new Map<string, DevAdminTeam>()
  for (const row of workspaces) {
    teamsById.set(row.id, {
      id: row.id,
      name: row.name,
      inviteCode: row.invite_code,
      baktishtStyle: Boolean(row.baktisht_style),
      createdBy: row.created_by,
      createdAt: row.created_at,
      lastActivityAt: later(row.created_at, row.updated_at),
      songCount: 0,
      setlistCount: 0,
      publishedSetlistCount: 0,
      latestServiceDate: null,
      members: [],
    })
  }

  for (const row of members) {
    const team = teamsById.get(row.workspace_id)
    if (!team) continue
    const member: DevAdminMember = {
      userId: row.user_id,
      role: row.role,
      roleTitle: text(row.role_title),
      displayName: text(row.display_name),
      joinedAt: row.created_at,
    }
    team.members.push(member)
    team.lastActivityAt = later(team.lastActivityAt, row.created_at)
  }

  for (const row of songs) {
    const team = teamsById.get(row.workspace_id)
    if (!team) continue
    team.songCount++
    team.lastActivityAt = later(team.lastActivityAt, row.updated_at)
  }

  for (const row of setlists) {
    const team = teamsById.get(row.workspace_id)
    if (!team) continue
    team.setlistCount++
    if (row.status === 'published') team.publishedSetlistCount++
    if (!team.latestServiceDate || row.service_date > team.latestServiceDate) {
      team.latestServiceDate = row.service_date
    }
    team.lastActivityAt = later(team.lastActivityAt, row.updated_at)
  }

  const teams = [...teamsById.values()]
  for (const team of teams) {
    team.members.sort(
      (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || Date.parse(a.joinedAt) - Date.parse(b.joinedAt),
    )
  }

  return { users, teams }
})
