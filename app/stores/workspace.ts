import { appT } from '~/utils/errors'
import { defineStore } from 'pinia'
import {
  canManageSetlists,
  type DbWorkspace,
  type DbWorkspaceMember,
  type Workspace,
  type WorkspaceMember,
} from '~~/shared/types'
import { mapMember, mapWorkspace } from '~/utils/mappers'
import { localStore } from '~/utils/storage'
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

const ACTIVE_WORKSPACE_KEY = 'worship-active-workspace'

export const useWorkspaceStore = defineStore('workspace', () => {
  const auth = useAuthStore()
  const workspace = ref<Workspace | null>(null)
  const membership = ref<WorkspaceMember | null>(null)
  const loading = ref(false)

  const canEditSetlists = computed(() => canManageSetlists(membership.value?.role) && !isLocalViewOnly())
  const canEditSongs = computed(() => canEditSetlists.value)
  const canEditMembers = computed(() => membership.value?.role === 'administrator' && !isLocalViewOnly())
  /** Переименование команды — только администратор (RLS workspaces_update_admin). */
  const canEditWorkspace = computed(() => canEditMembers.value)
  /** Режим отображения команды выбирает только её создатель. */
  const canChooseDisplayMode = computed(() => {
    const userId = auth.user?.id
    return canEditWorkspace.value && Boolean(userId) && workspace.value?.createdBy === userId && membership.value?.userId === userId
  })
  const hasWorkspace = computed(() => Boolean(workspace.value && membership.value))
  const baktishtStyle = computed(() => workspace.value?.baktishtStyle === true)

  function applyWorkspace(ws: Workspace, member: WorkspaceMember) {
    workspace.value = ws
    membership.value = member
    localStore.set(ACTIVE_WORKSPACE_KEY, ws.id)
  }

  function clear() {
    workspace.value = null
    membership.value = null
    localStore.remove(ACTIVE_WORKSPACE_KEY)
  }

  async function withLoading<T>(run: () => Promise<T>): Promise<T> {
    loading.value = true
    try {
      return await run()
    } finally {
      loading.value = false
    }
  }

  async function loadCurrent(options?: { quiet?: boolean }): Promise<void> {
    const userId = auth.user?.id
    if (!userId) return clear()

    const quiet = Boolean(options?.quiet)
    if (!quiet) loading.value = true
    try {
      if (membership.value && membership.value.userId !== userId) clear()
      await ensureOfflineCache()
      if (hasWorkspace.value) {
        if (isBrowserOffline()) {
          useOfflineMode().markServingLocal()
          return
        }
        // Повторный вход: сразу отдаём сохранённую команду, сеть догоняет фоном.
        if (!quiet) {
          void loadCurrent({ quiet: true }).catch(() => undefined)
          return
        }
      }

      const supabase = getSupabaseBrowserClient()
      // Без живой сессии запрос уходит анонимно и RLS возвращает пустой список.
      const requireLiveSession = async () => {
        const { data: live, error: sessionError } = await supabase.auth.getSession()
        if (live.session?.user.id !== userId) throw sessionError ?? new Error(appT('errors.noSession'))
      }
      await requireLiveSession()

      // Newest first — invite join should win over an older empty team
      const { data, error } = await supabase
        .from('workspace_members')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
      if (error) throw error
      if (auth.user?.id !== userId) return

      const rows = (data ?? []) as DbWorkspaceMember[]
      if (!rows.length) {
        await requireLiveSession()
        return clear()
      }

      const preferredId = localStore.get(ACTIVE_WORKSPACE_KEY)
      const memberRow = rows.find((row) => row.workspace_id === preferredId) ?? rows[0]!
      const { data: ws, error: wsError } = await supabase
        .from('workspaces')
        .select('*')
        .eq('id', memberRow.workspace_id)
        .single()
      if (wsError) throw wsError
      if (auth.user?.id !== userId) return

      applyWorkspace(mapWorkspace(ws as DbWorkspace), mapMember(memberRow))
      useOfflineMode().markNetworkOk()
      scheduleOfflinePersist()
    } catch (e) {
      if (isNetworkFailure(e) && (await hydrateOfflineSnapshot(userId))) {
        useOfflineMode().markServingLocal()
        return
      }
      throw e
    } finally {
      if (!quiet) loading.value = false
    }
  }

  async function enterWorkspace(
    rpc: 'create_workspace' | 'join_workspace_by_invite',
    args: Record<string, string>,
    missingKey: string,
    openFailedKey: string,
  ) {
    assertWritable()
    const user = auth.user
    if (!user) throw new Error(appT('errors.noSession'))

    await withLoading(async () => {
      try {
        const supabase = getSupabaseBrowserClient()
        const { data, error } = await supabase.rpc(rpc, {
          ...args,
          p_display_name: resolveAuthDisplayName(user),
        })
        if (error) throw error
        if (!data) throw new Error(appT(missingKey))

        const row = data as DbWorkspace
        localStore.set(ACTIVE_WORKSPACE_KEY, row.id)

        const { data: member, error: memberError } = await supabase
          .from('workspace_members')
          .select('*')
          .eq('workspace_id', row.id)
          .eq('user_id', user.id)
          .maybeSingle()
        if (memberError) throw memberError
        if (!member) throw new Error(appT(openFailedKey))

        applyWorkspace(mapWorkspace(row), mapMember(member as DbWorkspaceMember))
      } catch (e) {
        // Avoid half-applied UI state (workspace without membership)
        if (!hasWorkspace.value) {
          workspace.value = null
          membership.value = null
        }
        throw e
      }
    })
  }

  function createWorkspace(name: string) {
    return enterWorkspace('create_workspace', { p_name: name.trim() }, 'common.genericError', 'common.loadFailed')
  }

  function joinByInviteCode(code: string) {
    return enterWorkspace(
      'join_workspace_by_invite',
      { p_code: code.trim().toUpperCase() },
      'errors.inviteNotFound',
      'errors.workspaceOpenFailed',
    )
  }

  function requireAdminWorkspace(): Workspace {
    assertWritable()
    if (!workspace.value) throw new Error(appT('errors.noWorkspace'))
    if (!canEditWorkspace.value) throw new Error(appT('common.genericError'))
    return workspace.value
  }

  async function patchWorkspace(id: string, patch: Record<string, unknown>) {
    const { data, error } = await getSupabaseBrowserClient()
      .from('workspaces')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single()
    if (error) throw error
    workspace.value = mapWorkspace(data as DbWorkspace)
  }

  async function updateWorkspaceName(name: string) {
    const current = requireAdminWorkspace()
    const next = name.replace(/\s+/g, ' ').trim()
    if (!next) throw new Error(appT('errors.nameRequired'))
    if (next !== current.name) await patchWorkspace(current.id, { name: next })
  }

  async function updateBaktishtStyle(enabled: boolean) {
    const previous = requireAdminWorkspace()
    if (Boolean(previous.baktishtStyle) === enabled) return

    workspace.value = { ...previous, baktishtStyle: enabled }
    try {
      await patchWorkspace(previous.id, { baktisht_style: enabled })
    } catch (e) {
      if (workspace.value?.id === previous.id) workspace.value = previous
      throw e
    }
  }

  async function chooseDisplayMode(plain: boolean) {
    const member = membership.value
    if (!member) throw new Error(appT('errors.noWorkspace'))
    if (!canChooseDisplayMode.value) throw new Error(appT('common.genericError'))
    await updateBaktishtStyle(plain)
    const { error } = await getSupabaseBrowserClient()
      .from('workspace_members')
      .update({ display_mode_prompt_seen: true })
      .eq('id', member.id)
    if (error) throw error

    if (membership.value?.id === member.id) {
      membership.value = { ...membership.value, displayModePromptSeen: true }
    }
    scheduleOfflinePersist()
  }

  async function leaveWorkspace() {
    assertWritable()
    const userId = auth.user?.id
    const workspaceId = workspace.value?.id
    const member = membership.value
    if (!userId || !workspaceId || !member) throw new Error(appT('errors.noWorkspace'))

    return withLoading(async () => {
      const supabase = getSupabaseBrowserClient()
      if (member.role === 'administrator') {
        const countMembers = () =>
          supabase.from('workspace_members').select('*', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
        const [{ count: total }, { count: admins }] = await Promise.all([
          countMembers(),
          countMembers().eq('role', 'administrator'),
        ])
        if ((admins ?? 0) <= 1 && (total ?? 0) > 1) throw new Error(appT('errors.lastAdmin'))
      }

      const { error } = await supabase
        .from('workspace_members')
        .delete()
        .eq('id', member.id)
        .eq('user_id', userId)
      if (error) throw error

      clear()
      // Switch to another team if the user still belongs somewhere
      await loadCurrent({ quiet: true })
      return { hasWorkspace: hasWorkspace.value }
    })
  }

  return {
    workspace,
    membership,
    loading,
    hasWorkspace,
    baktishtStyle,
    canEditSongs,
    canEditSetlists,
    canEditMembers,
    canEditWorkspace,
    canChooseDisplayMode,
    loadCurrent,
    createWorkspace,
    joinByInviteCode,
    updateWorkspaceName,
    chooseDisplayMode,
    leaveWorkspace,
    clear,
  }
})
