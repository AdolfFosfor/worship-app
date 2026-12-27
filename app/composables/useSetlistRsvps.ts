import { appT } from '~/utils/errors'
import type { DbSetlistRsvp, SetlistRsvp, SetlistRsvpStatus } from '~~/shared/types'
import { mapSetlistRsvp } from '~/utils/mappers'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useWorkspaceStore } from '~/stores/workspace'
import { isBrowserOffline, isNetworkFailure } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  scheduleOfflinePersist,
  assertWritable,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'

export function useSetlistRsvps(setlistId: MaybeRefOrGetter<string>) {
  const rsvps = ref<SetlistRsvp[]>([])
  const loading = ref(false)
  const saving = ref(false)
  const library = useOfflineLibraryState()
  const offline = useOfflineMode()
  const workspace = useWorkspaceStore()

  async function fetchRsvps(quiet = false): Promise<void> {
    const id = toValue(setlistId)
    if (!id) {
      rsvps.value = []
      return
    }

    if (!quiet) loading.value = true
    await ensureOfflineCache()
    const cached = library.rsvps.value[id] ?? (library.setlistsComplete.value ? [] : undefined)
    if (cached) {
      rsvps.value = cached
      if (isBrowserOffline()) {
        offline.markServingLocal()
        loading.value = false
        return
      }
      if (!quiet) {
        loading.value = false
        void fetchRsvps(true).catch(() => {})
        return
      }
    }
    try {
      const { data, error } = await getSupabaseBrowserClient()
        .from('setlist_rsvps')
        .select('*')
        .eq('setlist_id', id)
      if (error) throw error
      rsvps.value = ((data ?? []) as DbSetlistRsvp[]).map(mapSetlistRsvp)
      library.rsvps.value = { ...library.rsvps.value, [id]: rsvps.value }
      scheduleOfflinePersist()
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      rsvps.value = library.rsvps.value[id] ?? rsvps.value
      offline.markServingLocal()
    } finally {
      loading.value = false
    }
  }

  async function upsertOwnStatus(status: SetlistRsvpStatus) {
    assertWritable()
    const memberId = workspace.membership?.id
    const id = toValue(setlistId)
    if (!memberId || !id) throw new Error(appT('errors.noWorkspace'))

    saving.value = true
    try {
      const { data, error } = await getSupabaseBrowserClient()
        .from('setlist_rsvps')
        .upsert({ setlist_id: id, member_id: memberId, status }, { onConflict: 'setlist_id,member_id' })
        .select('*')
        .single()
      if (error) throw error
      const mapped = mapSetlistRsvp(data as DbSetlistRsvp)
      rsvps.value = [...rsvps.value.filter((r) => r.memberId !== memberId), mapped]
    } finally {
      saving.value = false
    }
  }

  return { rsvps, loading, saving, fetchRsvps, upsertOwnStatus }
}
