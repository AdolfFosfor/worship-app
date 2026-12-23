import type {
  RepertoirePulseSummary,
  RepertoireSongStat,
  Setlist,
  SetlistRsvp,
  SongMemberNote,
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
let hydratePromise: Promise<OfflineSnapshot | null> | null = null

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
  /** Локальная версия — только просмотр, без любых записей. */
  const viewOnly = showLocalBanner

  return {
    offline,
    localMode,
    showLocalBanner,
    viewOnly,
    syncOfflineFlag,
    markServingLocal,
    markNetworkOk,
  }
}

/** Читать кэш сразу: нет сети или уже показана локальная версия. */
export function shouldServeLocalCache(): boolean {
  return isLocalViewOnly()
}

/** Локальная версия сейчас только читает сохранённые данные. */
export function isLocalViewOnly(): boolean {
  if (!import.meta.client) return false
  const offline = useState('worship-offline', () => isBrowserOffline())
  const localMode = useState('worship-local-mode', () => isBrowserOffline())
  return offline.value || localMode.value || isBrowserOffline()
}

export function assertWritable() {
  if (!isLocalViewOnly()) return
  const { t } = useAppLocale()
  throw new Error(t('offline.viewOnly'))
}

export function useOfflineLibraryState() {
  const setlists = useState<Setlist[]>('offline-setlists-list', () => [])
  const members = useState<WorkspaceMember[]>('offline-members-list', () => [])
  const pulseSummary = useState<RepertoirePulseSummary | null>('repertoire-pulse-summary', () => null)
  const pulseSongs = useState<RepertoireSongStat[] | null>('repertoire-pulse-songs', () => null)
  const pulsePeriod = useState<string | null>('repertoire-pulse-period', () => null)
  const notes = useState<Record<string, SongMemberNote>>('offline-song-notes', () => ({}))
  const rsvps = useState<Record<string, SetlistRsvp[]>>('offline-setlist-rsvps', () => ({}))
  const songsComplete = useState('offline-songs-complete', () => false)
  const setlistsComplete = useState('offline-setlists-complete', () => false)
  return {
    setlists,
    members,
    pulseSummary,
    pulseSongs,
    pulsePeriod,
    notes,
    rsvps,
    songsComplete,
    setlistsComplete,
  }
}

/** Один локальный hydrate на сессию: страницы ждут его, сеть для этого не нужна. */
export function ensureOfflineCache(): Promise<OfflineSnapshot | null> {
  if (!import.meta.client) return Promise.resolve(null)
  if (!hydratePromise) {
    hydratePromise = (async () => {
      const auth = useAuthStore()
      if (!auth.user) {
        hydratePromise = null
        return null
      }
      return hydrateOfflineSnapshot(auth.user.id)
    })()
  }
  return hydratePromise
}

export function resetOfflineCacheHydration() {
  hydratePromise = null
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
  const detailCounts = new Map(snapshot.setlistDetails.map((item) => [item.id, item.items.length]))
  const setlistsWithCounts = snapshot.setlists.map((item) => (
    typeof item.itemCount === 'number'
      ? item
      : { ...item, itemCount: detailCounts.get(item.id) ?? item.itemCount }
  ))
  if (!library.setlists.value.length) {
    library.setlists.value = setlistsWithCounts
  } else {
    library.setlists.value = library.setlists.value.map((item) => (
      typeof item.itemCount === 'number'
        ? item
        : { ...item, itemCount: detailCounts.get(item.id) ?? item.itemCount }
    ))
  }
  if (!library.members.value.length) library.members.value = snapshot.members
  if (!Object.keys(library.notes.value).length && snapshot.notes?.length) {
    library.notes.value = Object.fromEntries(snapshot.notes.map((note) => [note.songId, note]))
  }
  if (!Object.keys(library.rsvps.value).length && snapshot.rsvps?.length) {
    const grouped: Record<string, SetlistRsvp[]> = {}
    for (const rsvp of snapshot.rsvps) {
      grouped[rsvp.setlistId] = [...(grouped[rsvp.setlistId] ?? []), rsvp]
    }
    library.rsvps.value = grouped
  }
  if (snapshot.songsComplete) library.songsComplete.value = true
  if (snapshot.setlistsComplete) library.setlistsComplete.value = true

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
  if (!library.pulsePeriod.value && snapshot.pulsePeriod) {
    library.pulsePeriod.value = snapshot.pulsePeriod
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
    notes: Object.values(library.notes.value),
    rsvps: Object.values(library.rsvps.value).flat(),
    songsComplete: library.songsComplete.value,
    setlistsComplete: library.setlistsComplete.value,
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
  library.notes.value = {}
  library.rsvps.value = {}
  library.songsComplete.value = false
  library.setlistsComplete.value = false
  resetOfflineCacheHydration()
  if (userId) await clearOfflineSnapshot(userId)
}
