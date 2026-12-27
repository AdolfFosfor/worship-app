import type {
  DbRepertoirePulseSummary,
  DbRepertoireSongStat,
  DbSetlistRsvp,
  DbSong,
  DbSongMemberNote,
  DbWorkspaceMember,
  SetlistRsvp,
} from '~~/shared/types'
import { REPERTOIRE_THRESHOLDS } from '~~/shared/repertoire/thresholds'
import {
  SETLIST_WITH_ITEMS_SELECT,
  findUpcomingSetlist,
  mapMember,
  mapSetlistRsvp,
  mapSetlistWithItems,
  mapSong,
  mapSongMemberNote,
  type SetlistJoinRow,
} from '~/utils/mappers'
import { mapPulseSummary, mapSongStat } from '~/utils/repertoire/map'
import { periodFromKey } from '~/utils/repertoire/period'
import { localTodayKey } from '~/utils/dates'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import {
  persistOfflineSnapshot,
  useOfflineLibraryState,
} from '~/composables/useOfflineMode'
import { isBrowserOffline } from '~/utils/offline/network'

let running: Promise<void> | null = null

async function yieldToUi() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Фоном добирает всю доступную базу команды.
 * Не вызывается на первом кадре: только после того, как экран уже открыт.
 */
export function prefetchWorkspaceLibrary() {
  running ??= prefetchWorkspaceLibraryInner().finally(() => {
    running = null
  })
  return running
}

async function prefetchWorkspaceLibraryInner() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  if (!auth.user || !workspace.workspace || !workspace.membership) return
  if (isBrowserOffline()) return

  const supabase = getSupabaseBrowserClient()
  const workspaceId = workspace.workspace.id
  const memberId = workspace.membership.id
  const library = useOfflineLibraryState()
  const { rememberSongs } = useSongCache()
  const { rememberSetlist } = useSetlistCache()

  const songsQuery = await supabase
    .from('songs')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('title', { ascending: true })
  if (!songsQuery.error) {
    const songs = ((songsQuery.data ?? []) as DbSong[]).map(mapSong)
    rememberSongs(songs)
    library.songsComplete.value = true
  }
  await yieldToUi()

  const membersQuery = await supabase
    .from('workspace_members')
    .select('*')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
  if (!membersQuery.error) {
    library.members.value = ((membersQuery.data ?? []) as DbWorkspaceMember[]).map(mapMember)
  }
  await yieldToUi()

  const notesQuery = await supabase
    .from('song_member_notes')
    .select('*')
    .eq('member_id', memberId)
  if (!notesQuery.error) {
    const notes = ((notesQuery.data ?? []) as DbSongMemberNote[]).map(mapSongMemberNote)
    library.notes.value = Object.fromEntries(notes.map((note) => [note.songId, note]))
  }
  await yieldToUi()

  const setlistsQuery = await supabase
    .from('setlists')
    .select(SETLIST_WITH_ITEMS_SELECT)
    .eq('workspace_id', workspaceId)
    .order('service_date', { ascending: false })
  if (!setlistsQuery.error) {
    const rows = (setlistsQuery.data ?? []) as SetlistJoinRow[]
    const details = rows.map((row) => {
      const detail = mapSetlistWithItems(row)
      detail.itemCount = detail.items.length
      rememberSetlist(detail)
      rememberSongs(detail.items.map((item) => item.song))
      return detail
    })
    library.setlists.value = details.map(({ items: _items, ...setlist }) => setlist)
    library.setlistsComplete.value = true

    const today = localTodayKey()
    const upcoming = useUpcomingSetlist()
    if (!upcoming.value || upcoming.value.serviceDate < today) {
      upcoming.value = findUpcomingSetlist(details, today)
    }

    const ids = rows.map((row) => row.id)
    if (ids.length) {
      const rsvpQuery = await supabase
        .from('setlist_rsvps')
        .select('*')
        .in('setlist_id', ids)
      if (!rsvpQuery.error) {
        const grouped: Record<string, SetlistRsvp[]> = Object.fromEntries(ids.map((id) => [id, []]))
        for (const row of (rsvpQuery.data ?? []) as DbSetlistRsvp[]) {
          const rsvp = mapSetlistRsvp(row)
          grouped[rsvp.setlistId]?.push(rsvp)
        }
        library.rsvps.value = grouped
      }
    } else {
      library.rsvps.value = {}
    }
  }

  await yieldToUi()

  const period = REPERTOIRE_THRESHOLDS.defaultPeriod
  const { from, today: pulseToday } = periodFromKey(period)
  const pulseArgs = { p_workspace_id: workspaceId, p_from: from, p_today: pulseToday }
  const [summaryQuery, pulseSongsQuery] = await Promise.all([
    supabase.rpc('repertoire_pulse_summary', pulseArgs),
    supabase.rpc('repertoire_pulse_songs', pulseArgs),
  ])
  if (!summaryQuery.error && summaryQuery.data) {
    library.pulseSummary.value = mapPulseSummary(summaryQuery.data as DbRepertoirePulseSummary)
    library.pulsePeriod.value = period
  }
  if (!pulseSongsQuery.error) {
    library.pulseSongs.value = ((pulseSongsQuery.data ?? []) as DbRepertoireSongStat[]).map(mapSongStat)
    library.pulsePeriod.value = period
  }

  await persistOfflineSnapshot()
}
