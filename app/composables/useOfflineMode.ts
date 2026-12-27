import type {
  RepertoirePulseSummary,
  RepertoireSongStat,
  Setlist,
  SetlistRsvp,
  SongMemberNote,
  WorkspaceMember,
} from '~~/shared/types'
import { appT } from '~/utils/errors'
import { isBrowserOffline } from '~/utils/offline/network'
import {
  clearOfflineSnapshot,
  readOfflineSnapshot,
  writeOfflineSnapshot,
  type OfflineSnapshot,
} from '~/utils/offline/store'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'

let persistTimer: ReturnType<typeof setTimeout> | undefined
let hydratePromise: Promise<OfflineSnapshot | null> | null = null

function offlineFlags() {
  return {
    offline: useState('worship-offline', () => isBrowserOffline()),
    localMode: useState('worship-local-mode', () => isBrowserOffline()),
  }
}

export function useOfflineMode() {
  const { offline, localMode } = offlineFlags()

  function syncOfflineFlag() {
    offline.value = isBrowserOffline()
    if (offline.value) localMode.value = true
  }

  function markServingLocal() {
    localMode.value = true
  }

  function markNetworkOk() {
    if (!isBrowserOffline()) localMode.value = false
  }

  /** Локальная версия — только просмотр, без любых записей. */
  const viewOnly = computed(() => offline.value || localMode.value)

  return { viewOnly, syncOfflineFlag, markServingLocal, markNetworkOk }
}

/** Локальная версия сейчас только читает сохранённые данные. */
export function isLocalViewOnly(): boolean {
  const { offline, localMode } = offlineFlags()
  return offline.value || localMode.value || isBrowserOffline()
}

export function assertWritable() {
  if (isLocalViewOnly()) throw new Error(appT('offline.viewOnly'))
}

export function useOfflineLibraryState() {
  return {
    setlists: useState<Setlist[]>('offline-setlists-list', () => []),
    members: useState<WorkspaceMember[]>('offline-members-list', () => []),
    pulseSummary: useState<RepertoirePulseSummary | null>('repertoire-pulse-summary', () => null),
    pulseSongs: useState<RepertoireSongStat[] | null>('repertoire-pulse-songs', () => null),
    pulsePeriod: useState<string | null>('repertoire-pulse-period', () => null),
    notes: useState<Record<string, SongMemberNote>>('offline-song-notes', () => ({})),
    rsvps: useState<Record<string, SetlistRsvp[]>>('offline-setlist-rsvps', () => ({})),
    songsComplete: useState('offline-songs-complete', () => false),
    setlistsComplete: useState('offline-setlists-complete', () => false),
  }
}

/** Один локальный hydrate на сессию: страницы ждут его, сеть для этого не нужна. */
export function ensureOfflineCache(): Promise<OfflineSnapshot | null> {
  if (hydratePromise) return hydratePromise
  const userId = useAuthStore().user?.id
  if (!userId) return Promise.resolve(null)
  hydratePromise = hydrateOfflineSnapshot(userId)
  return hydratePromise
}

export async function hydrateOfflineSnapshot(userId: string): Promise<OfflineSnapshot | null> {
  const snapshot = await readOfflineSnapshot(userId)
  if (!snapshot || snapshot.userId !== userId || snapshot.membership?.userId !== userId) return null
  if (useAuthStore().user?.id !== userId) return null

  const workspace = useWorkspaceStore()
  if (!workspace.hasWorkspace) {
    workspace.workspace = snapshot.workspace
    workspace.membership = snapshot.membership
  }

  const { rememberSetlist } = useSetlistCache()
  useSongCache().rememberSongs(snapshot.songs)
  for (const setlist of snapshot.setlistDetails) rememberSetlist(setlist)

  const library = useOfflineLibraryState()
  const detailCounts = new Map(snapshot.setlistDetails.map((item) => [item.id, item.items.length]))
  const baseSetlists = library.setlists.value.length ? library.setlists.value : snapshot.setlists
  library.setlists.value = baseSetlists.map((item) =>
    typeof item.itemCount === 'number'
      ? item
      : { ...item, itemCount: detailCounts.get(item.id) ?? item.itemCount },
  )
  if (!library.members.value.length) library.members.value = snapshot.members
  if (!Object.keys(library.notes.value).length && snapshot.notes?.length) {
    library.notes.value = Object.fromEntries(snapshot.notes.map((note) => [note.songId, note]))
  }
  if (!Object.keys(library.rsvps.value).length && snapshot.rsvps?.length) {
    const grouped: Record<string, SetlistRsvp[]> = {}
    for (const rsvp of snapshot.rsvps) (grouped[rsvp.setlistId] ??= []).push(rsvp)
    library.rsvps.value = grouped
  }
  if (snapshot.songsComplete) library.songsComplete.value = true
  if (snapshot.setlistsComplete) library.setlistsComplete.value = true

  const upcoming = useUpcomingSetlist()
  if (!upcoming.value && snapshot.upcomingId) {
    upcoming.value = snapshot.setlistDetails.find((item) => item.id === snapshot.upcomingId) ?? null
  }

  library.pulseSummary.value ||= snapshot.pulseSummary ?? null
  library.pulseSongs.value ||= snapshot.pulseSongs ?? null
  library.pulsePeriod.value ||= snapshot.pulsePeriod ?? null

  return snapshot
}

export function scheduleOfflinePersist() {
  clearTimeout(persistTimer)
  persistTimer = setTimeout(() => void persistOfflineSnapshot(), 250)
}

export async function persistOfflineSnapshot() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  if (!auth.user || !workspace.workspace || workspace.membership?.userId !== auth.user.id) return

  const library = useOfflineLibraryState()
  await writeOfflineSnapshot({
    userId: auth.user.id,
    workspace: workspace.workspace,
    membership: workspace.membership,
    songs: Object.values(useSongCache().songById.value),
    setlists: library.setlists.value,
    setlistDetails: Object.values(useSetlistCache().setlistById.value),
    upcomingId: useUpcomingSetlist().value?.id ?? null,
    members: library.members.value,
    notes: Object.values(library.notes.value),
    rsvps: Object.values(library.rsvps.value).flat(),
    songsComplete: library.songsComplete.value,
    setlistsComplete: library.setlistsComplete.value,
    pulseSummary: library.pulseSummary.value,
    pulseSongs: library.pulseSongs.value,
    pulsePeriod: library.pulsePeriod.value,
    savedAt: Date.now(),
  })
}

export async function clearOfflineLibrary(userId?: string | null) {
  const library = useOfflineLibraryState()
  library.setlists.value = []
  library.members.value = []
  library.notes.value = {}
  library.rsvps.value = {}
  library.songsComplete.value = false
  library.setlistsComplete.value = false
  hydratePromise = null
  if (userId) await clearOfflineSnapshot(userId)
}
