import { appT } from '~/utils/errors'
import type { DbSongMemberNote, SongMemberNote, SongSectionNotes } from '~~/shared/types'
import { mapSongMemberNote } from '~/utils/mappers'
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

function pruneSectionNotes(notes: SongSectionNotes): SongSectionNotes {
  const out: SongSectionNotes = {}
  for (const [key, value] of Object.entries(notes)) {
    const trimmed = value.trim()
    if (trimmed) out[key] = trimmed
  }
  return out
}

/** Личные заметки текущего участника к песне (трек + секции). */
export function useSongMemberNote(songId: MaybeRefOrGetter<string>) {
  const workspace = useWorkspaceStore()
  const offline = useOfflineMode()
  const { notes } = useOfflineLibraryState()
  const note = ref<SongMemberNote | null>(null)
  const saving = ref(false)

  const trackBody = computed(() => note.value?.body?.trim() || '')
  const sectionNotes = computed<SongSectionNotes>(() => note.value?.sectionNotes ?? {})

  function store(id: string, next: SongMemberNote | null) {
    note.value = next
    const { [id]: _prev, ...rest } = notes.value
    notes.value = next ? { ...rest, [id]: next } : rest
    scheduleOfflinePersist()
  }

  async function fetchNote() {
    const id = toValue(songId)
    const memberId = workspace.membership?.id
    if (!id || !memberId) {
      note.value = null
      return
    }

    await ensureOfflineCache()
    const cached = notes.value[id] ?? null
    if (isBrowserOffline()) {
      note.value = cached
      offline.markServingLocal()
      return
    }
    if (cached) note.value = cached
    try {
      const { data, error } = await getSupabaseBrowserClient()
        .from('song_member_notes')
        .select('*')
        .eq('song_id', id)
        .eq('member_id', memberId)
        .maybeSingle()
      if (error) throw error
      store(id, data ? mapSongMemberNote(data as DbSongMemberNote) : null)
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      note.value = notes.value[id] ?? note.value
      offline.markServingLocal()
    }
  }

  async function persist(body: string, sections: SongSectionNotes) {
    assertWritable()
    const memberId = workspace.membership?.id
    const workspaceId = workspace.workspace?.id
    const id = toValue(songId)
    if (!memberId || !workspaceId || !id) throw new Error(appT('errors.noWorkspace'))

    const nextBody = body.trim()
    const nextSections = pruneSectionNotes(sections)

    saving.value = true
    try {
      const supabase = getSupabaseBrowserClient()
      if (!nextBody && !Object.keys(nextSections).length) {
        if (!note.value) return
        const { error } = await supabase.from('song_member_notes').delete().eq('id', note.value.id)
        if (error) throw error
        store(id, null)
        return
      }

      const { data, error } = await supabase
        .from('song_member_notes')
        .upsert(
          { workspace_id: workspaceId, song_id: id, member_id: memberId, body: nextBody, section_notes: nextSections },
          { onConflict: 'song_id,member_id' },
        )
        .select('*')
        .single()
      if (error) throw error
      store(id, mapSongMemberNote(data as DbSongMemberNote))
    } finally {
      saving.value = false
    }
  }

  function saveTrackNote(body: string) {
    return persist(body, sectionNotes.value)
  }

  function saveSectionNote(sectionId: string, text: string) {
    return persist(note.value?.body ?? '', { ...sectionNotes.value, [sectionId]: text })
  }

  return { trackBody, sectionNotes, saving, fetchNote, saveTrackNote, saveSectionNote }
}
