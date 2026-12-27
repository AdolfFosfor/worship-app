import { appT, errorMessage } from '~/utils/errors'
import type { DbWorkspaceMember, MemberRole, WorkspaceMember } from '~~/shared/types'
import { mapMember } from '~/utils/mappers'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useWorkspaceStore } from '~/stores/workspace'
import { useAuthStore } from '~/stores/auth'
import { isBrowserOffline, isNetworkFailure } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'

export function useMembers() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const offline = useOfflineMode()
  const { members: cachedMembers } = useOfflineLibraryState()
  const members = ref<WorkspaceMember[]>([...cachedMembers.value])
  const loading = ref(false)
  const error = ref<string | null>(null)

  async function fetchMembers(opts?: { quiet?: boolean }): Promise<void> {
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) {
      members.value = []
      return
    }

    const quiet = Boolean(opts?.quiet)
    if (!quiet) loading.value = true
    error.value = null
    try {
      await ensureOfflineCache()
      const cached = cachedMembers.value
      if (cached.length && (isBrowserOffline() || !quiet)) {
        members.value = [...cached]
        if (isBrowserOffline()) offline.markServingLocal()
        else void fetchMembers({ quiet: true }).catch(() => undefined)
        return
      }
      if (!members.value.length) members.value = [...cached]

      const { data, error: qError } = await getSupabaseBrowserClient()
        .from('workspace_members')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true })
      if (qError) throw qError
      members.value = ((data ?? []) as DbWorkspaceMember[]).map(mapMember)
      cachedMembers.value = members.value
      scheduleOfflinePersist()
    } catch (e) {
      if (isNetworkFailure(e)) {
        let cached = cachedMembers.value
        if (!cached.length && auth.user) cached = (await hydrateOfflineSnapshot(auth.user.id))?.members ?? []
        if (cached.length) {
          members.value = cached
          offline.markServingLocal()
          return
        }
      }
      error.value = errorMessage(e, appT('members.loadFailed'))
      throw e
    } finally {
      if (!quiet) loading.value = false
    }
  }

  async function updateRole(memberId: string, role: MemberRole, roleTitle: string) {
    assertWritable()
    const { data, error: qError } = await getSupabaseBrowserClient()
      .from('workspace_members')
      .update({ role, role_title: roleTitle.trim() || null })
      .eq('id', memberId)
      .select('*')
      .single()
    if (qError) throw qError
    const member = mapMember(data as DbWorkspaceMember)
    members.value = members.value.map((m) => (m.id === memberId ? member : m))
  }

  async function removeMember(memberId: string) {
    assertWritable()
    const { error: qError } = await getSupabaseBrowserClient().from('workspace_members').delete().eq('id', memberId)
    if (qError) throw qError
    members.value = members.value.filter((m) => m.id !== memberId)
  }

  return { members, loading, error, fetchMembers, updateRole, removeMember }
}
