import { defineStore } from 'pinia'
import type {
  DbWorkspace,
  DbWorkspaceMember,
  MemberRole,
  Workspace,
  WorkspaceMember,
} from '~~/shared/types'
import {
  canManageMembers,
  canManageSetlists,
  canManageSongs,
} from '~~/shared/types'
import { mapMember, mapWorkspace } from '~/utils/mappers'
import { readActiveWorkspaceId, writeActiveWorkspaceId } from '~/utils/activeWorkspace'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { resolveAuthDisplayName, useAuthStore } from '~/stores/auth'
import { isBrowserOffline, isNetworkFailure } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  isLocalViewOnly,
  useOfflineMode,
} from '~/composables/useOfflineMode'

export const useWorkspaceStore = defineStore('workspace', () => {
  const workspace = ref<Workspace | null>(null)
  const membership = ref<WorkspaceMember | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  const role = computed<MemberRole | null>(() => membership.value?.role ?? null)
  const canEditSongs = computed(() => canManageSongs(role.value) && !isLocalViewOnly())
  const canEditSetlists = computed(() => canManageSetlists(role.value) && !isLocalViewOnly())
  const canEditMembers = computed(() => canManageMembers(role.value) && !isLocalViewOnly())
  /** Переименование команды — только администратор (RLS workspaces_update_admin). */
  const canEditWorkspace = computed(() => canManageMembers(role.value) && !isLocalViewOnly())
  const hasWorkspace = computed(() => Boolean(workspace.value && membership.value))
  const baktishtStyle = computed(() => workspace.value?.baktishtStyle === true)

  function applyWorkspace(ws: Workspace, member: WorkspaceMember) {
    workspace.value = ws
    membership.value = member
    writeActiveWorkspaceId(ws.id)
  }

  function clear() {
    workspace.value = null
    membership.value = null
    error.value = null
    writeActiveWorkspaceId(null)
  }

  async function loadMembershipForWorkspace(
    workspaceId: string,
    userId: string,
  ): Promise<WorkspaceMember | null> {
    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('workspace_members')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('user_id', userId)
      .maybeSingle()
    if (qError) throw qError
    return data ? mapMember(data as DbWorkspaceMember) : null
  }

  async function loadCurrent(options?: { quiet?: boolean }) {
    const auth = useAuthStore()
    if (!auth.user) {
      clear()
      return null
    }

    if (!options?.quiet) loading.value = true
    error.value = null
    await ensureOfflineCache()
    if (workspace.value && membership.value) {
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        if (!options?.quiet) loading.value = false
        return { workspace: workspace.value, membership: membership.value }
      }
      // Повторный вход: сразу отдаём сохранённую команду, сеть догоняет фоном.
      if (!options?.quiet) {
        loading.value = false
        void loadCurrent({ quiet: true }).catch(() => undefined)
        return { workspace: workspace.value, membership: membership.value }
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      // Newest first — invite join should win over an older empty team
      const { data, error: qError } = await supabase
        .from('workspace_members')
        .select('*')
        .eq('user_id', auth.user.id)
        .order('created_at', { ascending: false })

      if (qError) throw qError

      const rows = (data ?? []) as DbWorkspaceMember[]
      if (!rows.length) {
        clear()
        return null
      }

      const preferredId = readActiveWorkspaceId()
      const memberRow =
        (preferredId ? rows.find((row) => row.workspace_id === preferredId) : undefined) ??
        rows[0]!

      membership.value = mapMember(memberRow)

      const { data: ws, error: wsError } = await supabase
        .from('workspaces')
        .select('*')
        .eq('id', memberRow.workspace_id)
        .single()
      if (wsError) throw wsError

      workspace.value = mapWorkspace(ws as DbWorkspace)
      writeActiveWorkspaceId(workspace.value.id)
      useOfflineMode().markNetworkOk()
      scheduleOfflinePersist()
      return { workspace: workspace.value, membership: membership.value }
    } catch (e) {
      if (isNetworkFailure(e) && auth.user) {
        const snapshot = await hydrateOfflineSnapshot(auth.user.id)
        if (snapshot) {
          useOfflineMode().markServingLocal()
          error.value = null
          return { workspace: workspace.value, membership: membership.value }
        }
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить команду'
      throw e
    } finally {
      if (!options?.quiet) loading.value = false
    }
  }

  async function createWorkspace(name: string) {
    assertWritable()
    const auth = useAuthStore()
    if (!auth.user) throw new Error('Not authenticated')

    loading.value = true
    error.value = null
    try {
      const supabase = getSupabaseBrowserClient()
      const displayName = resolveAuthDisplayName(auth.user)

      const { data: ws, error: rpcError } = await supabase.rpc('create_workspace', {
        p_name: name.trim(),
        p_display_name: displayName,
      })

      if (rpcError) throw rpcError
      if (!ws) throw new Error('Не удалось создать команду')

      const workspaceRow = ws as DbWorkspace
      writeActiveWorkspaceId(workspaceRow.id)

      const member = await loadMembershipForWorkspace(workspaceRow.id, auth.user.id)
      if (!member) throw new Error('Не удалось загрузить участника после создания')

      applyWorkspace(mapWorkspace(workspaceRow), member)
      return workspace.value
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось создать команду'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function joinByInviteCode(code: string) {
    assertWritable()
    const auth = useAuthStore()
    if (!auth.user) throw new Error('Not authenticated')

    loading.value = true
    error.value = null
    try {
      const supabase = getSupabaseBrowserClient()
      const displayName = resolveAuthDisplayName(auth.user)

      const { data: ws, error: rpcError } = await supabase.rpc('join_workspace_by_invite', {
        p_code: code.trim().toUpperCase(),
        p_display_name: displayName,
      })

      if (rpcError) throw rpcError
      if (!ws) throw new Error('Код приглашения не найден')

      const workspaceRow = ws as DbWorkspace
      writeActiveWorkspaceId(workspaceRow.id)

      const member = await loadMembershipForWorkspace(workspaceRow.id, auth.user.id)
      if (!member) {
        throw new Error('Вы добавлены, но команду не удалось открыть. Обновите приложение.')
      }

      applyWorkspace(mapWorkspace(workspaceRow), member)
      return workspace.value
    } catch (e) {
      // Avoid half-applied UI state (workspace without membership)
      if (!membership.value || !workspace.value) {
        workspace.value = null
        membership.value = null
      }
      error.value = e instanceof Error ? e.message : 'Не удалось присоединиться'
      throw e
    } finally {
      loading.value = false
    }
  }

  async function updateWorkspaceName(name: string) {
    assertWritable()
    if (!workspace.value) throw new Error('No workspace')
    if (!canEditWorkspace.value) throw new Error('Forbidden')

    const next = name.replace(/\s+/g, ' ').trim()
    if (!next) throw new Error('Empty name')
    if (next === workspace.value.name) return workspace.value

    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('workspaces')
      .update({ name: next })
      .eq('id', workspace.value.id)
      .select('*')
      .single()
    if (qError) throw qError

    workspace.value = mapWorkspace(data as DbWorkspace)
    return workspace.value
  }

  async function updateBaktishtStyle(enabled: boolean) {
    assertWritable()
    if (!workspace.value) throw new Error('No workspace')
    if (!canEditWorkspace.value) throw new Error('Forbidden')

    const previous = workspace.value
    if (Boolean(previous.baktishtStyle) === enabled) return previous

    workspace.value = { ...previous, baktishtStyle: enabled }
    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('workspaces')
      .update({ baktisht_style: enabled })
      .eq('id', previous.id)
      .select('*')
      .single()
    if (qError) {
      if (workspace.value?.id === previous.id) workspace.value = previous
      throw qError
    }

    workspace.value = mapWorkspace(data as DbWorkspace)
    scheduleOfflinePersist()
    return workspace.value
  }

  async function chooseDisplayMode(plain: boolean) {
    assertWritable()
    const member = membership.value
    if (!workspace.value || !member) throw new Error('No workspace')
    if (!canEditWorkspace.value) throw new Error('Forbidden')

    await updateBaktishtStyle(plain)
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase
      .from('workspace_members')
      .update({ display_mode_prompt_seen: true })
      .eq('id', member.id)
    if (qError) throw qError

    if (membership.value?.id === member.id) {
      membership.value = { ...membership.value, displayModePromptSeen: true }
    }
    scheduleOfflinePersist()
  }

  async function leaveWorkspace() {
    assertWritable()
    const auth = useAuthStore()
    if (!auth.user || !workspace.value || !membership.value) {
      throw new Error('Нет активной команды')
    }

    loading.value = true
    error.value = null
    try {
      const supabase = getSupabaseBrowserClient()
      const workspaceId = workspace.value.id
      const membershipId = membership.value.id

      if (membership.value.role === 'administrator') {
        const [{ count: total }, { count: admins }] = await Promise.all([
          supabase
            .from('workspace_members')
            .select('*', { count: 'exact', head: true })
            .eq('workspace_id', workspaceId),
          supabase
            .from('workspace_members')
            .select('*', { count: 'exact', head: true })
            .eq('workspace_id', workspaceId)
            .eq('role', 'administrator'),
        ])

        if ((admins ?? 0) <= 1 && (total ?? 0) > 1) {
          throw new Error('Назначьте другого администратора перед выходом')
        }
      }

      const { error: delError } = await supabase
        .from('workspace_members')
        .delete()
        .eq('id', membershipId)
        .eq('user_id', auth.user.id)

      if (delError) throw delError

      writeActiveWorkspaceId(null)
      workspace.value = null
      membership.value = null

      // Switch to another team if the user still belongs somewhere
      await loadCurrent({ quiet: true })
      return { hasWorkspace: hasWorkspace.value }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Не удалось выйти из команды'
      throw e
    } finally {
      loading.value = false
    }
  }

  return {
    workspace,
    membership,
    role,
    loading,
    error,
    hasWorkspace,
    baktishtStyle,
    canEditSongs,
    canEditSetlists,
    canEditMembers,
    canEditWorkspace,
    loadCurrent,
    createWorkspace,
    joinByInviteCode,
    updateWorkspaceName,
    updateBaktishtStyle,
    chooseDisplayMode,
    leaveWorkspace,
    clear,
  }
})
