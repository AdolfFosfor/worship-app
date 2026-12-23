import type {
  DbRepertoirePulseSummary,
  DbRepertoireSongStat,
  DbSetlist,
  DbSetlistItem,
  DbSetlistRsvp,
  DbSong,
  DbSongMemberNote,
  DbWorkspaceMember,
  SetlistWithItems,
} from '~~/shared/types'
import { REPERTOIRE_THRESHOLDS } from '~~/shared/repertoire/thresholds'
import { mapMember, mapSetlist, mapSetlistItem, mapSetlistRsvp, mapSong, mapSongMemberNote } from '~/utils/mappers'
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

type SetlistItemJoinRow = DbSetlistItem & { songs: DbSong | null }
type SetlistJoinRow = DbSetlist & { setlist_items?: SetlistItemJoinRow[] | null }

let running: Promise<void> | null = null

function mapJoinedItems(rows: SetlistItemJoinRow[] | null | undefined) {
  return (rows ?? [])
    .flatMap((row) => {
      if (!row.songs) return []
      return [{
        ...mapSetlistItem(row),
        song: mapSong(row.songs),
      }]
    })
    .sort((a, b) => a.position - b.position)
}

async function yieldToUi() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * Фоном добирает всю доступную базу команды.
 * Не вызывается на первом кадре: только после того, как экран уже открыт.
 */
export function prefetchWorkspaceLibrary() {
  if (running) return running
  running = prefetchWorkspaceLibraryInner().finally(() => {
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
    .select('*, setlist_items(*, songs(*))')
    .eq('workspace_id', workspaceId)
    .order('service_date', { ascending: false })
  if (!setlistsQuery.error) {
    const rows = (setlistsQuery.data ?? []) as SetlistJoinRow[]
    const details = rows.map((row) => {
      const items = mapJoinedItems(row.setlist_items)
      const detail: SetlistWithItems = {
        ...mapSetlist(row),
        itemCount: items.length,
        items,
      }
      rememberSetlist(detail)
      rememberSongs(items.map((item) => item.song))
      return detail
    })
    library.setlists.value = details.map((detail) => ({
      id: detail.id,
      workspaceId: detail.workspaceId,
      title: detail.title,
      serviceDate: detail.serviceDate,
      status: detail.status,
      publishedAt: detail.publishedAt,
      publishedBy: detail.publishedBy,
      createdBy: detail.createdBy,
      createdAt: detail.createdAt,
      updatedAt: detail.updatedAt,
      itemCount: detail.itemCount,
    }))
    library.setlistsComplete.value = true

    const today = localTodayKey()
    const upcoming = useState<SetlistWithItems | null>('setlists-upcoming-cache', () => null)
    const next = details
      .filter((item) => item.status === 'published' && item.serviceDate >= today)
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate))[0] ?? null
    if (!upcoming.value || upcoming.value.serviceDate < today) upcoming.value = next

    const ids = rows.map((row) => row.id)
    if (ids.length) {
      const rsvpQuery = await supabase
        .from('setlist_rsvps')
        .select('*')
        .in('setlist_id', ids)
      if (!rsvpQuery.error) {
        const grouped: Record<string, ReturnType<typeof mapSetlistRsvp>[]> = {}
        for (const row of (rsvpQuery.data ?? []) as DbSetlistRsvp[]) {
          const rsvp = mapSetlistRsvp(row)
          grouped[rsvp.setlistId] = [...(grouped[rsvp.setlistId] ?? []), rsvp]
        }
        for (const id of ids) grouped[id] ??= []
        library.rsvps.value = grouped
      }
    } else {
      library.rsvps.value = {}
    }
  }

  await yieldToUi()

  const period = REPERTOIRE_THRESHOLDS.defaultPeriod
  const { from, today: pulseToday } = periodFromKey(period)
  const [summaryQuery, pulseSongsQuery] = await Promise.all([
    supabase.rpc('repertoire_pulse_summary', {
      p_workspace_id: workspaceId,
      p_from: from,
      p_today: pulseToday,
    }),
    supabase.rpc('repertoire_pulse_songs', {
      p_workspace_id: workspaceId,
      p_from: from,
      p_today: pulseToday,
    }),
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
