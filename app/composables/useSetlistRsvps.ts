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
  const error = ref<string | null>(null)
  const saving = ref(false)

  async function fetchRsvps(opts?: { quiet?: boolean }) {
    const id = toValue(setlistId)
    if (!id) {
      rsvps.value = []
      return []
    }

    if (!opts?.quiet) loading.value = true
    error.value = null
    await ensureOfflineCache()
    const libraryState = useOfflineLibraryState()
    const cached = libraryState.rsvps.value[id]
      ?? (libraryState.setlistsComplete.value ? [] : undefined)
    if (cached) rsvps.value = cached
    if (cached && (isBrowserOffline() || !opts?.quiet)) {
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        if (!opts?.quiet) loading.value = false
        return rsvps.value
      }
      if (!opts?.quiet) {
        loading.value = false
        void fetchRsvps({ quiet: true })
        return rsvps.value
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase
        .from('setlist_rsvps')
        .select('*')
        .eq('setlist_id', id)
      if (qError) throw qError
      rsvps.value = ((data ?? []) as DbSetlistRsvp[]).map(mapSetlistRsvp)
      const library = useOfflineLibraryState()
      library.rsvps.value = { ...library.rsvps.value, [id]: rsvps.value }
      scheduleOfflinePersist()
      return rsvps.value
    } catch (e) {
      if (isNetworkFailure(e)) {
        rsvps.value = useOfflineLibraryState().rsvps.value[id] ?? rsvps.value
        useOfflineMode().markServingLocal()
        error.value = null
        return rsvps.value
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить ответы'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function upsertOwnStatus(status: SetlistRsvpStatus) {
    assertWritable()
    const workspace = useWorkspaceStore()
    const memberId = workspace.membership?.id
    const id = toValue(setlistId)
    if (!memberId || !id) {
      throw new Error('Нет членства в команде')
    }

    saving.value = true
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase
        .from('setlist_rsvps')
        .upsert(
          {
            setlist_id: id,
            member_id: memberId,
            status,
          },
          { onConflict: 'setlist_id,member_id' },
        )
        .select('*')
        .single()
      if (qError) throw qError

      const mapped = mapSetlistRsvp(data as DbSetlistRsvp)
      const idx = rsvps.value.findIndex((r) => r.memberId === memberId)
      if (idx >= 0) {
        rsvps.value = rsvps.value.map((r, i) => (i === idx ? mapped : r))
      } else {
        rsvps.value = [...rsvps.value, mapped]
      }
      return mapped
    } finally {
      saving.value = false
    }
  }

  function statusForMember(memberId: string): SetlistRsvpStatus | null {
    return rsvps.value.find((r) => r.memberId === memberId)?.status ?? null
  }

  return {
    rsvps,
    loading,
    error,
    saving,
    fetchRsvps,
    upsertOwnStatus,
    statusForMember,
  }
}
