import type {
  RepertoirePulseSummary,
  RepertoireSongStat,
  Setlist,
  WorkspaceMember,
} from '~~/shared/types'
import { isBrowserOffline } from '~/utils/offline/network'
import {
  clearOfflineSnapshot,
  readOfflineSnapshot,
  writeOfflineSnapshot,
  type OfflineSnapshot,
} from '~/utils/offline/store'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'

let persistTimer: ReturnType<typeof setTimeout> | null = null

export function useOfflineMode() {
  const offline = useState('worship-offline', () => isBrowserOffline())
  const localMode = useState('worship-local-mode', () => isBrowserOffline())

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

  const showLocalBanner = computed(() => offline.value || localMode.value)

  return {
    offline,
    localMode,
    showLocalBanner,
    syncOfflineFlag,
    markServingLocal,
    markNetworkOk,
  }
}

export function useOfflineLibraryState() {
  const setlists = useState<Setlist[]>('offline-setlists-list', () => [])
  const members = useState<WorkspaceMember[]>('offline-members-list', () => [])
  const pulseSummary = useState<RepertoirePulseSummary | null>('repertoire-pulse-summary', () => null)
  const pulseSongs = useState<RepertoireSongStat[] | null>('repertoire-pulse-songs', () => null)
  const pulsePeriod = useState<string | null>('repertoire-pulse-period', () => null)
  return { setlists, members, pulseSummary, pulseSongs, pulsePeriod }
}

export async function hydrateOfflineSnapshot(userId: string): Promise<OfflineSnapshot | null> {
  const snapshot = await readOfflineSnapshot(userId)
  if (!snapshot || snapshot.userId !== userId) return null

  const workspace = useWorkspaceStore()
  if (!workspace.hasWorkspace) {
    workspace.workspace = snapshot.workspace
    workspace.membership = snapshot.membership
  }

  const { rememberSongs } = useSongCache()
  const { rememberSetlist } = useSetlistCache()
  rememberSongs(snapshot.songs)
  for (const setlist of snapshot.setlistDetails) rememberSetlist(setlist)

  const library = useOfflineLibraryState()
  if (!library.setlists.value.length) library.setlists.value = snapshot.setlists
  if (!library.members.value.length) library.members.value = snapshot.members

  const upcoming = useState<import('~~/shared/types').SetlistWithItems | null>(
    'setlists-upcoming-cache',
    () => null,
  )
  if (!upcoming.value && snapshot.upcomingId) {
    upcoming.value =
      snapshot.setlistDetails.find((item) => item.id === snapshot.upcomingId) ?? null
  }

  if (!library.pulseSummary.value && snapshot.pulseSummary) {
    library.pulseSummary.value = snapshot.pulseSummary
  }
  if (!library.pulseSongs.value && snapshot.pulseSongs) {
    library.pulseSongs.value = snapshot.pulseSongs
  }

  return snapshot
}

export function scheduleOfflinePersist() {
  if (!import.meta.client) return
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = null
    void persistOfflineSnapshot()
  }, 250)
}

export async function persistOfflineSnapshot() {
  if (!import.meta.client) return
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  if (!auth.user || !workspace.workspace || !workspace.membership) return

  const { songById } = useSongCache()
  const { setlistById } = useSetlistCache()
  const library = useOfflineLibraryState()
  const upcoming = useState<import('~~/shared/types').SetlistWithItems | null>(
    'setlists-upcoming-cache',
    () => null,
  )

  const snapshot: OfflineSnapshot = {
    userId: auth.user.id,
    workspace: workspace.workspace,
    membership: workspace.membership,
    songs: Object.values(songById.value),
    setlists: library.setlists.value,
    setlistDetails: Object.values(setlistById.value),
    upcomingId: upcoming.value?.id ?? null,
    members: library.members.value,
    pulseSummary: library.pulseSummary.value,
    pulseSongs: library.pulseSongs.value,
    pulsePeriod: library.pulsePeriod.value,
    savedAt: Date.now(),
  }
  await writeOfflineSnapshot(snapshot)
}

export async function clearOfflineLibrary(userId?: string | null) {
  const library = useOfflineLibraryState()
  library.setlists.value = []
  library.members.value = []
  if (userId) await clearOfflineSnapshot(userId)
}
