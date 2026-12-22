import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import {
  hydrateOfflineSnapshot,
  persistOfflineSnapshot,
  useOfflineMode,
} from '~/composables/useOfflineMode'

async function warmLibrary() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  if (!auth.user || !workspace.workspace) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    await hydrateOfflineSnapshot(auth.user.id)
    return
  }

  const songs = useSongs()
  const setlists = useSetlists()
  const members = useMembers()
  await Promise.allSettled([
    songs.fetchSongs(undefined, { quiet: true }),
    setlists.fetchSetlists({ quiet: true }),
    setlists.getUpcoming(),
    members.fetchMembers({ quiet: true }),
  ])
  await persistOfflineSnapshot()
}

export default defineNuxtPlugin(async () => {
  const auth = useAuthStore()
  const offline = useOfflineMode()
  offline.syncOfflineFlag()

  if (auth.user) {
    await hydrateOfflineSnapshot(auth.user.id)
  }

  const onOffline = () => {
    offline.syncOfflineFlag()
  }
  const onOnline = () => {
    offline.syncOfflineFlag()
    void warmLibrary().then(() => {
      offline.markNetworkOk()
    })
  }

  window.addEventListener('offline', onOffline)
  window.addEventListener('online', onOnline)

  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
  }

  void warmLibrary()
})
