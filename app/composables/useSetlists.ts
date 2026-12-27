import { appT, errorMessage, httpErrorStatus } from '~/utils/errors'
import type { DbSetlist, Setlist, SetlistInput, SetlistWithItems } from '~~/shared/types'
import {
  SETLIST_WITH_ITEMS_SELECT,
  findUpcomingSetlist,
  mapSetlist,
  mapSetlistItemWithSong,
  mapSetlistWithItems,
  type SetlistItemJoinRow,
  type SetlistJoinRow,
} from '~/utils/mappers'
import { localTodayKey } from '~/utils/dates'
import { postWithSession } from '~/utils/auth/accessToken'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { isNetworkFailure, isBrowserOffline, withNetworkTimeout } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  isLocalViewOnly,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { prefetchWorkspaceLibrary } from '~/utils/offline/prefetch'

type PublishResult = { publishedAt: string; publishedBy: string }

export function useSetlists() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const offline = useOfflineMode()
  const library = useOfflineLibraryState()
  const { bump: bumpSetlistsRevision } = useSetlistsRevision()
  const { peekSetlist, forgetSetlist } = useSetlistCache()
  const setlists = ref<Setlist[]>([...library.setlists.value])
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** Общий кэш ближайшего сета с песнями — без второй «вспышки» пиллов на главной/списке. */
  const upcoming = useUpcomingSetlist()

  function rehydrate() {
    return auth.user ? hydrateOfflineSnapshot(auth.user.id) : Promise.resolve(null)
  }

  function withCachedItemCounts(list: Setlist[]) {
    return list.map((item) => {
      if (typeof item.itemCount === 'number') return item
      const detail = peekSetlist(item.id)
      return detail ? { ...item, itemCount: detail.items.length } : item
    })
  }

  function upcomingFromCache(): SetlistWithItems | null | undefined {
    const today = localTodayKey()
    if (upcoming.value && upcoming.value.serviceDate >= today) return upcoming.value
    const complete = library.setlistsComplete.value
    if (!complete && !library.setlists.value.length) return undefined
    const next = findUpcomingSetlist(library.setlists.value, today)
    if (!next) return complete ? null : undefined
    return peekSetlist(next.id) ?? undefined
  }

  function serveUpcoming(value: SetlistWithItems | null) {
    upcoming.value = value
    if (value) warmSetlistSession(value)
    return value
  }

  async function fetchSetlists(opts?: { quiet?: boolean }): Promise<Setlist[]> {
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) {
      setlists.value = []
      return setlists.value
    }

    const quiet = Boolean(opts?.quiet)
    if (!quiet) loading.value = true
    error.value = null
    try {
      await ensureOfflineCache()
      const cachedList = withCachedItemCounts(library.setlists.value)
      if (cachedList.length && (isBrowserOffline() || !quiet)) {
        setlists.value = cachedList
        library.setlists.value = cachedList
        if (isBrowserOffline()) offline.markServingLocal()
        else void fetchSetlists({ quiet: true }).catch(() => undefined)
        return setlists.value
      }

      const { data, error: qError } = await getSupabaseBrowserClient()
        .from('setlists')
        .select('*, setlist_items(count)')
        .eq('workspace_id', workspaceId)
        .order('service_date', { ascending: false })
      if (qError) throw qError
      setlists.value = ((data ?? []) as DbSetlist[]).map(mapSetlist)
      library.setlists.value = setlists.value
      offline.markNetworkOk()
      scheduleOfflinePersist()
      if (!library.setlistsComplete.value) void prefetchWorkspaceLibrary()
      return setlists.value
    } catch (e) {
      if (isNetworkFailure(e)) {
        const cached = library.setlists.value.length ? library.setlists.value : (await rehydrate())?.setlists
        if (cached?.length) {
          setlists.value = cached
          offline.markServingLocal()
          return setlists.value
        }
      }
      error.value = errorMessage(e, appT('setlists.loadFailed'))
      throw e
    } finally {
      if (!quiet) loading.value = false
    }
  }

  async function getUpcoming(quiet = false): Promise<SetlistWithItems | null> {
    const workspaceId = workspace.workspace?.id
    if (!workspaceId) return serveUpcoming(null)
    const today = localTodayKey()
    // Кэш мог пережить смену календарного дня (UTC ≠ локальная дата).
    if (upcoming.value && upcoming.value.serviceDate < today) upcoming.value = null
    await ensureOfflineCache()
    const cachedUpcoming = upcomingFromCache()
    if (cachedUpcoming !== undefined && (isBrowserOffline() || !quiet)) {
      if (isBrowserOffline()) offline.markServingLocal()
      else void getUpcoming(true).catch(() => undefined)
      return serveUpcoming(cachedUpcoming)
    }
    try {
      // Один запрос: сет + песни — UI не мигает пустым hero.
      const { data, error: qError } = await getSupabaseBrowserClient()
        .from('setlists')
        .select(SETLIST_WITH_ITEMS_SELECT)
        .eq('workspace_id', workspaceId)
        .eq('status', 'published')
        .gte('service_date', today)
        .order('service_date', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (qError) throw qError
      const result = serveUpcoming(data ? mapSetlistWithItems(data as SetlistJoinRow) : null)
      scheduleOfflinePersist()
      return result
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      await rehydrate()
      const cached = upcomingFromCache()
      if (cached === undefined) throw e
      offline.markServingLocal()
      return serveUpcoming(cached)
    }
  }

  async function getSetlist(id: string, opts?: { force?: boolean }): Promise<SetlistWithItems> {
    await ensureOfflineCache()
    const readCached = () => peekSetlist(id) ?? (upcoming.value?.id === id ? upcoming.value : null)
    let cachedNow = readCached()
    if (!cachedNow) {
      await rehydrate()
      cachedNow = readCached()
    }
    const serveLocal = isLocalViewOnly()
    if (cachedNow && (!opts?.force || serveLocal)) {
      if (serveLocal) offline.markServingLocal()
      else void getSetlist(id, { force: true }).catch(() => undefined)
      warmSetlistSession(cachedNow)
      return cachedNow
    }

    try {
      const query = getSupabaseBrowserClient().from('setlists').select(SETLIST_WITH_ITEMS_SELECT).eq('id', id).single()
      const { data, error: setlistError } = await withNetworkTimeout(Promise.resolve(query), cachedNow ? 3500 : 10000)
      if (setlistError) throw setlistError

      const result = mapSetlistWithItems(data as SetlistJoinRow)
      if (upcoming.value?.id === result.id) upcoming.value = result
      warmSetlistSession(result)
      scheduleOfflinePersist()
      return result
    } catch (e) {
      let cached = isNetworkFailure(e) || isLocalViewOnly() ? readCached() : null
      if (!cached) {
        await rehydrate()
        cached = readCached()
      }
      if (!cached) throw e
      offline.markServingLocal()
      warmSetlistSession(cached)
      return cached
    }
  }

  async function createSetlist(input: SetlistInput) {
    assertWritable()
    if (!workspace.workspace || !auth.user) throw new Error(appT('errors.noWorkspace'))

    const { data, error: qError } = await getSupabaseBrowserClient()
      .from('setlists')
      .insert({
        workspace_id: workspace.workspace.id,
        title: input.title.trim(),
        service_date: input.serviceDate,
        status: 'draft',
        created_by: auth.user.id,
      })
      .select('*')
      .single()
    if (qError) throw qError
    const setlist = mapSetlist(data as DbSetlist)
    setlists.value = [setlist, ...setlists.value]
    bumpSetlistsRevision()
    return setlist
  }

  async function updateSetlist(id: string, input: SetlistInput) {
    assertWritable()
    const { data, error: qError } = await getSupabaseBrowserClient()
      .from('setlists')
      .update({ title: input.title.trim(), service_date: input.serviceDate })
      .eq('id', id)
      .select('*')
      .single()
    if (qError) throw qError
    const setlist = mapSetlist(data as DbSetlist)
    setlists.value = setlists.value.map((s) => (s.id === id ? setlist : s))
    bumpSetlistsRevision()
  }

  async function deleteSetlist(id: string) {
    assertWritable()
    const { error: qError } = await getSupabaseBrowserClient().from('setlists').delete().eq('id', id)
    if (qError) throw qError
    setlists.value = setlists.value.filter((s) => s.id !== id)
    forgetSetlist(id)
    if (upcoming.value?.id === id) upcoming.value = null
    const stageSetlist = useStageSetlist()
    if (stageSetlist.value?.id === id) stageSetlist.value = null
    bumpSetlistsRevision()
  }

  /** Publish draft → team Telegram DMs (server). */
  async function publishSetlist(id: string) {
    assertWritable()
    let result: PublishResult
    try {
      result = await postWithSession<PublishResult>(`/api/setlists/${id}/publish`)
    } catch (err) {
      if (httpErrorStatus(err) !== 409) throw err
      // Already published (e.g. previous attempt updated DB but failed on notify).
      result = { publishedAt: new Date().toISOString(), publishedBy: '' }
    }

    const patch = {
      status: 'published' as const,
      publishedAt: result.publishedAt,
      publishedBy: result.publishedBy || null,
    }
    setlists.value = setlists.value.map((s) => (s.id === id ? { ...s, ...patch } : s))
    if (upcoming.value?.id === id) upcoming.value = { ...upcoming.value, ...patch }
    const cached = peekSetlist(id)
    if (cached) warmSetlistSession({ ...cached, ...patch })
    bumpSetlistsRevision()
    return patch
  }

  /** Dev-only: re-send publish Telegram DMs (no status change). */
  async function resendSetlistNotify(id: string) {
    assertWritable()
    return postWithSession<{ notified: number; failed: number }>(`/api/setlists/${id}/notify-resend`)
  }

  async function setlistIdsWithSong(ids: string[], songId: string): Promise<Set<string>> {
    try {
      const { data, error: qError } = await getSupabaseBrowserClient()
        .from('setlist_items')
        .select('setlist_id')
        .in('setlist_id', ids)
        .eq('song_id', songId)
      if (qError) throw qError
      return new Set((data ?? []).map((row: { setlist_id: string }) => row.setlist_id))
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      const found = new Set<string>()
      for (const id of ids) {
        const cached = peekSetlist(id)
        if (!cached) continue
        offline.markServingLocal()
        if (cached.items.some((item) => item.songId === songId)) found.add(id)
      }
      return found
    }
  }

  /**
   * Ближайшие (не просроченные) сет-листы:
   * available — куда ещё можно добавить;
   * alreadyIn — где песня уже есть (показываем в пикере, без выбора).
   */
  async function listUpcomingSetlistsForSong(songId: string) {
    const today = localTodayKey()
    const list = (await fetchSetlists())
      .filter((s) => s.serviceDate >= today)
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate))
    if (!list.length) return { available: [], alreadyIn: [] }
    const used = await setlistIdsWithSong(list.map((s) => s.id), songId)
    return {
      available: list.filter((s) => !used.has(s.id)),
      alreadyIn: list.filter((s) => used.has(s.id)),
    }
  }

  async function addSongToSetlist(setlistId: string, songId: string, key: string | null = null) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { data: existing, error: existingError } = await supabase
      .from('setlist_items')
      .select('position')
      .eq('setlist_id', setlistId)
      .order('position', { ascending: false })
      .limit(1)
    if (existingError) throw existingError
    const nextPos = ((existing?.[0] as { position?: number } | undefined)?.position ?? -1) + 1

    const { data, error: qError } = await supabase
      .from('setlist_items')
      .insert({
        setlist_id: setlistId,
        song_id: songId,
        position: nextPos,
        ...(workspace.baktishtStyle ? { chord_sheet_key: key } : { key }),
      })
      .select('*, songs(*)')
      .single()
    if (qError) throw qError

    const item = mapSetlistItemWithSong(data as SetlistItemJoinRow)
    if (!item) throw new Error(appT('songs.notFound'))
    bumpSetlistsRevision()
    return item
  }

  async function removeItem(itemId: string) {
    assertWritable()
    const { error: qError } = await getSupabaseBrowserClient().from('setlist_items').delete().eq('id', itemId)
    if (qError) throw qError
    bumpSetlistsRevision()
  }

  /** Serialize concurrent DnD so two mid-flight updates cannot collide. */
  let reorderQueue: Promise<void> = Promise.resolve()

  async function reorderItems(setlistId: string, orderedIds: string[]) {
    assertWritable()
    const next = reorderQueue.then(async () => {
      const { error: rpcError } = await getSupabaseBrowserClient().rpc('reorder_setlist_items', {
        p_setlist_id: setlistId,
        p_ordered_ids: orderedIds,
      })
      if (rpcError) throw rpcError
      bumpSetlistsRevision()
    })
    reorderQueue = next.catch(() => undefined)
    await next
  }

  return {
    setlists,
    loading,
    error,
    upcoming,
    fetchSetlists,
    getUpcoming,
    getSetlist,
    createSetlist,
    updateSetlist,
    deleteSetlist,
    publishSetlist,
    resendSetlistNotify,
    listUpcomingSetlistsForSong,
    addSongToSetlist,
    removeItem,
    reorderItems,
  }
}
