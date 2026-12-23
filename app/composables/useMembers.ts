import type { DbWorkspaceMember, MemberRole, WorkspaceMember } from '~~/shared/types'
import { mapMember } from '~/utils/mappers'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useWorkspaceStore } from '~/stores/workspace'
import { isBrowserOffline, isNetworkFailure } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { useAuthStore } from '~/stores/auth'

export function useMembers() {
  const cachedMembers = useOfflineLibraryState().members
  const members = ref<WorkspaceMember[]>([...cachedMembers.value])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function fetchMembers(opts?: { quiet?: boolean }) {
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) {
      members.value = []
      return []
    }
    if (!members.value.length && cachedMembers.value.length) {
      members.value = [...cachedMembers.value]
    }

    if (!opts?.quiet) loading.value = true
    error.value = null
    await ensureOfflineCache()
    if (!members.value.length && cachedMembers.value.length) {
      members.value = [...cachedMembers.value]
    }
    if (cachedMembers.value.length && (isBrowserOffline() || !opts?.quiet)) {
      members.value = [...cachedMembers.value]
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        if (!opts?.quiet) loading.value = false
        return members.value
      }
      if (!opts?.quiet) {
        loading.value = false
        void fetchMembers({ quiet: true })
        return members.value
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase
        .from('workspace_members')
        .select('*')
        .eq('workspace_id', workspace.workspace.id)
        .order('created_at', { ascending: true })
      if (qError) throw qError
      members.value = ((data ?? []) as DbWorkspaceMember[]).map(mapMember)
      useOfflineLibraryState().members.value = members.value
      scheduleOfflinePersist()
      return members.value
    } catch (e) {
      let cached = useOfflineLibraryState().members.value
      if (!cached.length && isNetworkFailure(e)) {
        const auth = useAuthStore()
        const snapshot = auth.user ? await hydrateOfflineSnapshot(auth.user.id) : null
        cached = snapshot?.members ?? []
      }
      if (isNetworkFailure(e) && cached.length) {
        members.value = cached
        useOfflineMode().markServingLocal()
        error.value = null
        return members.value
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить участников'
      throw e
    } finally {
      if (!opts?.quiet) loading.value = false
    }
  }

  async function updateRole(
    memberId: string,
    role: MemberRole,
    roleTitle: string | null = null,
  ) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const title = roleTitle?.trim() || null
    const { data, error: qError } = await supabase
      .from('workspace_members')
      .update({ role, role_title: title })
      .eq('id', memberId)
      .select('*')
      .single()
    if (qError) throw qError
    const member = mapMember(data as DbWorkspaceMember)
    members.value = members.value.map((m) => (m.id === memberId ? member : m))
    return member
  }

  async function removeMember(memberId: string) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase
      .from('workspace_members')
      .delete()
      .eq('id', memberId)
    if (qError) throw qError
    members.value = members.value.filter((m) => m.id !== memberId)
  }

  return {
    members,
    loading,
    error,
    fetchMembers,
    updateRole,
    removeMember,
  }
}
