import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import { canManageSetlists, type MemberRole } from '../../shared/types/workspace'
import { requireAuthUser } from './authUser'
import {
  botMessage,
  formatSetlistPublishedHtml,
  formatSetlistPublishedRichHtml,
  type BotSongRow,
} from '../../shared/i18n/botMessages'
import {
  sendSetlistPublishedMessage,
  TelegramBotApiError,
} from './telegramBotApi'
import { hasTelegramBot, telegramBotToken, telegramMiniAppUrl } from './telegramConfig'
import {
  filterTelegramNotifyRecipients,
  parseTelegramNotifyAllowlist,
} from './telegramNotifyAllowlist'

type SetlistNotifySong = {
  title: string
  key: string
  sounding_key: string | null
  chord_sheet_sounding_key?: string | null
}

type SetlistNotifyRow = {
  id: string
  workspace_id: string
  title: string
  service_date: string
  status: string
  created_by: string | null
  workspaces?: { baktisht_style: boolean } | null
  setlist_items?: Array<{
    position: number
    key: string | null
    chord_sheet_key?: string | null
    songs: SetlistNotifySong | null
  }> | null
}

const SETLIST_NOTIFY_SELECT =
  'id, workspace_id, title, service_date, status, created_by, workspaces(baktisht_style), setlist_items(position, key, chord_sheet_key, songs(title, key, sounding_key, chord_sheet_sounding_key))'

/** Сет-лист из `:id`, доступный только лидерам команды. */
export async function requireLeaderSetlist(event: H3Event, forbiddenMessage: string) {
  const setlistId = getRouterParam(event, 'id')
  if (!setlistId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing setlist id' })
  }

  const { user, supabase } = await requireAuthUser(event)

  const { data, error } = await supabase
    .from('setlists')
    .select(SETLIST_NOTIFY_SELECT)
    .eq('id', setlistId)
    .single()

  if (error || !data) {
    throw createError({ statusCode: 404, statusMessage: 'Setlist not found' })
  }

  const setlist = data as unknown as SetlistNotifyRow

  const { data: membership, error: membershipError } = await supabase
    .from('workspace_members')
    .select('role')
    .eq('workspace_id', setlist.workspace_id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (membershipError) {
    throw createError({
      statusCode: 500,
      statusMessage: membershipError.message || 'Membership check failed',
    })
  }

  if (!canManageSetlists(membership?.role as MemberRole | undefined)) {
    throw createError({ statusCode: 403, statusMessage: forbiddenMessage })
  }

  return { user, supabase, setlist }
}

function toBotSongRows(
  items: NonNullable<SetlistNotifyRow['setlist_items']>,
  plain = false,
): BotSongRow[] {
  const sorted = [...items].sort((a, b) => a.position - b.position)
  const rows: BotSongRow[] = []
  for (const item of sorted) {
    const song = item.songs
    const title = song?.title?.trim()
    if (!song || !title) continue
    const key = plain
      ? item.chord_sheet_key?.trim() || song.chord_sheet_sounding_key?.trim() || null
      : item.key?.trim()
        || song.sounding_key?.trim()
        || song.key?.trim()
        || null
    rows.push({ title, key })
  }
  return rows
}

async function resolveUserLanguageCodes(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const unique = [...new Set(userIds.filter(Boolean))]
  await Promise.all(
    unique.map(async (userId) => {
      try {
        const { data } = await supabase.auth.admin.getUserById(userId)
        const code = data?.user?.user_metadata?.language_code
        out.set(userId, typeof code === 'string' ? code.trim() || null : null)
      } catch {
        out.set(userId, null)
      }
    }),
  )
  return out
}

/** Best-effort Telegram DMs for a published (or preview) setlist. */
export async function notifySetlistPublished(params: {
  event: H3Event
  supabase: SupabaseClient
  setlist: SetlistNotifyRow
  /** Fallback, если у получателя нет language_code в metadata. */
  fallbackLanguageCode?: string | null
  logPrefix?: string
}): Promise<{ notified: number; failed: number }> {
  const {
    event,
    supabase,
    setlist,
    fallbackLanguageCode = null,
    logPrefix = '[setlists/notify]',
  } = params

  let notified = 0
  let failed = 0

  const botToken = telegramBotToken()
  if (!hasTelegramBot(botToken)) {
    return { notified, failed }
  }

  try {
    const { data: members, error: membersError } = await supabase
      .from('workspace_members')
      .select('user_id, display_name')
      .eq('workspace_id', setlist.workspace_id)

    if (membersError) {
      console.error(logPrefix, 'members', membersError.message)
      return { notified, failed }
    }

    const memberRows = members ?? []
    const userIds = memberRows.map((m) => m.user_id as string).filter(Boolean)
    const authorName =
      (setlist.created_by
        ? memberRows.find((m) => m.user_id === setlist.created_by)?.display_name
        : null)?.trim() || null

    type Recipient = { chatId: number; userId: string }
    let accountRows: Recipient[] = []
    if (userIds.length) {
      const { data: accounts, error: accountsError } = await supabase
        .from('telegram_accounts')
        .select('telegram_id, user_id')
        .in('user_id', userIds)
      if (accountsError) {
        console.error(logPrefix, 'telegram_accounts', accountsError.message)
      } else {
        accountRows = (accounts ?? [])
          .map((a) => ({
            chatId: Number(a.telegram_id),
            userId: String(a.user_id),
          }))
          .filter((a) => Number.isFinite(a.chatId) && a.chatId > 0 && a.userId)
      }
    }

    const config = useRuntimeConfig()
    const allowlist = parseTelegramNotifyAllowlist(
      (config.telegramNotifyAllowlist as string | number | undefined) ??
        process.env.NUXT_TELEGRAM_NOTIFY_ALLOWLIST ??
        '',
    )
    const allowedChatIds = new Set(
      filterTelegramNotifyRecipients(
        accountRows.map((a) => a.chatId),
        allowlist,
      ),
    )
    const recipients = accountRows.filter((a) => allowedChatIds.has(a.chatId))
    const songs = toBotSongRows(
      setlist.setlist_items ?? [],
      setlist.workspaces?.baktisht_style === true,
    )

    const setlistUrl = `${telegramMiniAppUrl(event)}/setlists/${setlist.id}`

    const languageByUser = await resolveUserLanguageCodes(
      supabase,
      recipients.map((r) => r.userId),
    )

    for (const { chatId, userId } of recipients) {
      const languageCode = languageByUser.get(userId) ?? fallbackLanguageCode
      const message = {
        languageCode,
        title: setlist.title,
        serviceDate: setlist.service_date,
        songs,
        authorName,
      }

      try {
        await sendSetlistPublishedMessage({
          botToken,
          chatId,
          richHtml: formatSetlistPublishedRichHtml(message),
          fallbackHtml: formatSetlistPublishedHtml(message),
          buttonText: botMessage('open', languageCode),
          webAppUrl: setlistUrl,
        })
        notified += 1
      } catch (err) {
        failed += 1
        const reason =
          err instanceof TelegramBotApiError ? err.message : 'send failed'
        console.error(logPrefix, 'notify', chatId, reason)
      }
    }
  } catch (err) {
    console.error(logPrefix, 'batch', err instanceof Error ? err.message : err)
  }

  return { notified, failed }
}
