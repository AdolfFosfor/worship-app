import type {
  DbSetlist,
  DbSetlistItem,
  DbSong,
  Setlist,
  SetlistInput,
  SetlistItemWithSong,
  SetlistWithItems,
} from '~~/shared/types'
import { mapSetlist, mapSetlistItem, mapSong } from '~/utils/mappers'
import { localTodayKey } from '~/utils/dates'
import { readDevSessionEmail, rememberDevSessionEmail } from '~/utils/devSessionEmail'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'
import { isNetworkFailure, isBrowserOffline, withNetworkTimeout } from '~/utils/offline/network'
import {
  ensureOfflineCache,
  hydrateOfflineSnapshot,
  scheduleOfflinePersist,
  assertWritable,
  shouldServeLocalCache,
  useOfflineLibraryState,
  useOfflineMode,
} from '~/composables/useOfflineMode'
import { prefetchWorkspaceLibrary } from '~/utils/offline/prefetch'

type SetlistItemJoinRow = DbSetlistItem & { songs: DbSong | null }
type SetlistJoinRow = DbSetlist & { setlist_items?: SetlistItemJoinRow[] | null }

function mapJoinedItems(rows: SetlistItemJoinRow[] | null | undefined): SetlistItemWithSong[] {
  return (rows ?? [])
    .map((row) => {
      if (!row.songs) throw new Error('Песня в сет-листе не найдена')
      return {
        ...mapSetlistItem(row),
        song: mapSong(row.songs),
      }
    })
    .sort((a, b) => a.position - b.position)
}

/** KeepAlive-страницы подтягивают данные, когда revision изменился. */
export function useSetlistsRevision() {
  const revision = useState('setlists-data-revision', () => 0)
  const { bumpRepertoirePulseRevision } = useRepertoirePulseRevision()

  function bumpSetlistsRevision() {
    revision.value += 1
    bumpRepertoirePulseRevision()
  }

  function syncSetlistsOnActivate(reload: () => void | Promise<void>) {
    const seen = ref(revision.value)

    onActivated(() => {
      if (seen.value === revision.value) return
      seen.value = revision.value
      void reload()
    })

    return {
      markSetlistsSynced() {
        seen.value = revision.value
      },
    }
  }

  return { setlistsRevision: revision, bumpSetlistsRevision, syncSetlistsOnActivate }
}

export function useSetlists() {
  const { bumpSetlistsRevision } = useSetlistsRevision()
  const { peekSetlist, forgetSetlist } = useSetlistCache()
  const setlists = ref<Setlist[]>([...useOfflineLibraryState().setlists.value])
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** Общий кэш ближайшего сета с песнями — без второй «вспышки» пиллов на главной/списке. */
  const upcoming = useState<SetlistWithItems | null>('setlists-upcoming-cache', () => null)

  function withCachedItemCounts(list: Setlist[]) {
    return list.map((item) => {
      if (typeof item.itemCount === 'number') return item
      const detail = peekSetlist(item.id)
      return detail ? { ...item, itemCount: detail.items.length } : item
    })
  }

  function upcomingFromCache(): SetlistWithItems | null | undefined {
    const library = useOfflineLibraryState()
    const today = localTodayKey()
    if (upcoming.value && upcoming.value.serviceDate >= today) return upcoming.value
    if (!library.setlistsComplete.value && !library.setlists.value.length) return undefined
    const next = library.setlists.value
      .filter((item) => item.status === 'published' && item.serviceDate >= today)
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate))[0]
    if (!next) return library.setlistsComplete.value ? null : undefined
    return peekSetlist(next.id) ?? undefined
  }

  async function fetchSetlists(opts?: { quiet?: boolean }) {
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) {
      setlists.value = []
      return []
    }

    const showLoading = !opts?.quiet
    if (showLoading) loading.value = true
    error.value = null
    await ensureOfflineCache()
    const cachedList = withCachedItemCounts(useOfflineLibraryState().setlists.value)
    if (cachedList.length && (isBrowserOffline() || !opts?.quiet)) {
      setlists.value = cachedList
      useOfflineLibraryState().setlists.value = cachedList
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        if (showLoading) loading.value = false
        return setlists.value
      }
      if (!opts?.quiet) {
        if (showLoading) loading.value = false
        void fetchSetlists({ quiet: true })
        return setlists.value
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase
        .from('setlists')
        .select('*, setlist_items(count)')
        .eq('workspace_id', workspace.workspace.id)
        .order('service_date', { ascending: false })
      if (qError) throw qError
      setlists.value = ((data ?? []) as DbSetlist[]).map(mapSetlist)
      useOfflineLibraryState().setlists.value = setlists.value
      useOfflineMode().markNetworkOk()
      scheduleOfflinePersist()
      if (!useOfflineLibraryState().setlistsComplete.value) {
        void prefetchWorkspaceLibrary()
      }
      return setlists.value
    } catch (e) {
      const cached = useOfflineLibraryState().setlists.value
      if (isNetworkFailure(e) && cached.length) {
        setlists.value = cached
        useOfflineMode().markServingLocal()
        error.value = null
        return setlists.value
      }
      if (isNetworkFailure(e)) {
        const auth = useAuthStore()
        const snapshot = auth.user ? await hydrateOfflineSnapshot(auth.user.id) : null
        if (snapshot?.setlists.length) {
          setlists.value = snapshot.setlists
          useOfflineMode().markServingLocal()
          error.value = null
          return setlists.value
        }
      }
      error.value = e instanceof Error ? e.message : 'Не удалось загрузить сет-листы'
      throw e
    } finally {
      if (showLoading) loading.value = false
    }
  }

  async function getUpcoming(opts?: { quiet?: boolean }): Promise<SetlistWithItems | null> {
    const workspace = useWorkspaceStore()
    if (!workspace.workspace) {
      upcoming.value = null
      return null
    }
    const today = localTodayKey()
    // Кэш мог пережить смену календарного дня (UTC ≠ локальная дата).
    if (upcoming.value && upcoming.value.serviceDate < today) {
      upcoming.value = null
    }
    await ensureOfflineCache()
    const cachedUpcoming = upcomingFromCache()
    if (cachedUpcoming !== undefined && (isBrowserOffline() || !opts?.quiet)) {
      upcoming.value = cachedUpcoming
      if (cachedUpcoming) warmSetlistSession(cachedUpcoming)
      if (isBrowserOffline()) {
        useOfflineMode().markServingLocal()
        return upcoming.value
      }
      if (!opts?.quiet) {
        void getUpcoming({ quiet: true }).catch(() => undefined)
        return upcoming.value
      }
    }
    try {
      const supabase = getSupabaseBrowserClient()
      // Один запрос: сет + песни — UI не мигает пустым hero.
      const { data, error: qError } = await supabase
        .from('setlists')
        .select('*, setlist_items(*, songs(*))')
        .eq('workspace_id', workspace.workspace.id)
        .eq('status', 'published')
        .gte('service_date', today)
        .order('service_date', { ascending: true })
        .limit(1)
        .maybeSingle()
      if (qError) throw qError
      if (!data) {
        upcoming.value = null
        scheduleOfflinePersist()
        return null
      }

      const row = data as SetlistJoinRow
      const result: SetlistWithItems = {
        ...mapSetlist(row),
        items: mapJoinedItems(row.setlist_items),
      }
      upcoming.value = result
      warmSetlistSession(result)
      scheduleOfflinePersist()
      return result
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      const auth = useAuthStore()
      if (auth.user) await hydrateOfflineSnapshot(auth.user.id)
      if (upcoming.value && upcoming.value.serviceDate >= today) {
        useOfflineMode().markServingLocal()
        warmSetlistSession(upcoming.value)
        return upcoming.value
      }
      const cached = upcomingFromCache()
      if (cached) {
        upcoming.value = cached
        useOfflineMode().markServingLocal()
        warmSetlistSession(cached)
        return cached
      }
      if (cached === null) {
        upcoming.value = null
        useOfflineMode().markServingLocal()
        return null
      }
      throw e
    }
  }

  async function getSetlist(
    id: string,
    opts?: { force?: boolean },
  ): Promise<SetlistWithItems> {
    await ensureOfflineCache()
    const readCached = () => peekSetlist(id) ?? (upcoming.value?.id === id ? upcoming.value : null)
    let cachedNow = readCached()
    if (!cachedNow) {
      const auth = useAuthStore()
      if (auth.user) {
        await hydrateOfflineSnapshot(auth.user.id)
        cachedNow = readCached()
      }
    }
    const serveLocal = shouldServeLocalCache()
    if (cachedNow && (!opts?.force || serveLocal)) {
      if (serveLocal) useOfflineMode().markServingLocal()
      else if (!opts?.force) void getSetlist(id, { force: true }).catch(() => undefined)
      warmSetlistSession(cachedNow)
      return cachedNow
    }

    try {
      const supabase = getSupabaseBrowserClient()
      const query = supabase
        .from('setlists')
        .select('*, setlist_items(*, songs(*))')
        .eq('id', id)
        .single()
      const { data, error: setlistError } = await withNetworkTimeout(
        Promise.resolve(query),
        cachedNow ? 3500 : 10000,
      )
      if (setlistError) throw setlistError

      const row = data as SetlistJoinRow
      const result: SetlistWithItems = {
        ...mapSetlist(row),
        items: mapJoinedItems(row.setlist_items),
      }
      if (upcoming.value?.id === result.id) {
        upcoming.value = result
      }
      warmSetlistSession(result)
      scheduleOfflinePersist()
      return result
    } catch (e) {
      const cached = readCached()
      if (cached && (isNetworkFailure(e) || shouldServeLocalCache())) {
        useOfflineMode().markServingLocal()
        warmSetlistSession(cached)
        return cached
      }
      const auth = useAuthStore()
      if (auth.user) {
        await hydrateOfflineSnapshot(auth.user.id)
        const hydrated = readCached()
        if (hydrated) {
          useOfflineMode().markServingLocal()
          warmSetlistSession(hydrated)
          return hydrated
        }
      }
      throw e
    }
  }

  async function createSetlist(input: SetlistInput) {
    assertWritable()
    const auth = useAuthStore()
    const workspace = useWorkspaceStore()
    if (!workspace.workspace || !auth.user) throw new Error('Нет активного workspace')

    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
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
    const supabase = getSupabaseBrowserClient()
    const { data, error: qError } = await supabase
      .from('setlists')
      .update({
        title: input.title.trim(),
        service_date: input.serviceDate,
      })
      .eq('id', id)
      .select('*')
      .single()
    if (qError) throw qError
    const setlist = mapSetlist(data as DbSetlist)
    setlists.value = setlists.value.map((s) => (s.id === id ? setlist : s))
    bumpSetlistsRevision()
    return setlist
  }

  async function deleteSetlist(id: string) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase.from('setlists').delete().eq('id', id)
    if (qError) throw qError
    setlists.value = setlists.value.filter((s) => s.id !== id)
    forgetSetlist(id)
    if (upcoming.value?.id === id) upcoming.value = null
    const stageSetlist = useState<SetlistWithItems | null>('chord-stage-setlist', () => null)
    if (stageSetlist.value?.id === id) stageSetlist.value = null
    bumpSetlistsRevision()
  }

  async function resolveAccessToken(): Promise<string> {
    const auth = useAuthStore()
    const supabase = getSupabaseBrowserClient()
    // Never refreshSession here — a stale refresh_token deletes the Auth session.
    const { data: current } = await supabase.auth.getSession()
    if (current.session) auth.session = current.session
    return current.session?.access_token || auth.session?.access_token || ''
  }

  async function reissueAccessToken(): Promise<string> {
    const auth = useAuthStore()
    const telegram = useTelegramApp()
    if (telegram.isTelegramEnvironment.value) {
      const initDataRaw = (await telegram.waitForInitDataRaw()) || telegram.getInitDataRaw()
      if (!initDataRaw) return ''
      await auth.signInWithTelegram(initDataRaw)
      return auth.session?.access_token || ''
    }

    // Browser / Dev Login: remint from hardcoded/saved email (zombie JWT otherwise sticks).
    const config = useRuntimeConfig()
    if (!config.public.allowTelegramDevMock) return ''
    const email = readDevSessionEmail()
    if (!email) return ''
    try {
      await auth.signInWithDevSession(email)
      rememberDevSessionEmail(email)
      return auth.session?.access_token || ''
    } catch {
      return ''
    }
  }

  /** Publish draft → team Telegram DMs (server). */
  async function publishSetlist(id: string) {
    assertWritable()
    let accessToken = await resolveAccessToken()
    if (!accessToken) {
      accessToken = await reissueAccessToken()
    }
    if (!accessToken) throw new Error('Нет активной сессии')

    type PublishResult = {
      published: boolean
      status: 'published'
      publishedAt: string
      publishedBy: string
      notified: number
      failed: number
    }

    async function postPublish(token: string) {
      return $fetch<PublishResult>(`/api/setlists/${id}/publish`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
    }

    let result: PublishResult
    try {
      result = await postPublish(accessToken)
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : typeof err === 'object' && err && 'status' in err
            ? Number((err as { status?: number }).status)
            : 0
      if (status === 409) {
        // Already published (e.g. previous attempt updated DB but failed on notify).
        const nowIso = new Date().toISOString()
        result = {
          published: true,
          status: 'published',
          publishedAt: nowIso,
          publishedBy: '',
          notified: 0,
          failed: 0,
        }
      } else if (status === 401) {
        const fresh = await reissueAccessToken()
        if (!fresh) throw err
        result = await postPublish(fresh)
      } else {
        throw err
      }
    }

    const patch = {
      status: 'published' as const,
      publishedAt: result.publishedAt,
      publishedBy: result.publishedBy || undefined,
    }
    setlists.value = setlists.value.map((s) =>
      s.id === id ? { ...s, ...patch } : s,
    )
    if (upcoming.value?.id === id) {
      upcoming.value = { ...upcoming.value, ...patch }
    }
    const cached = peekSetlist(id)
    if (cached) warmSetlistSession({ ...cached, ...patch })
    bumpSetlistsRevision()
    return result
  }

  /** Dev-only: re-send publish Telegram DMs (no status change). */
  async function resendSetlistNotify(id: string) {
    assertWritable()
    let accessToken = await resolveAccessToken()
    if (!accessToken) {
      accessToken = await reissueAccessToken()
    }
    if (!accessToken) throw new Error('Нет активной сессии')

    type ResendResult = {
      resent: boolean
      notified: number
      failed: number
    }

    async function postResend(token: string) {
      return $fetch<ResendResult>(`/api/setlists/${id}/notify-resend`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
    }

    try {
      return await postResend(accessToken)
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err && 'statusCode' in err
          ? Number((err as { statusCode?: number }).statusCode)
          : typeof err === 'object' && err && 'status' in err
            ? Number((err as { status?: number }).status)
            : 0
      if (status !== 401) throw err
      const fresh = await reissueAccessToken()
      if (!fresh) throw err
      return postResend(fresh)
    }
  }

  async function songInSetlist(setlistId: string, songId: string) {
    try {
      const supabase = getSupabaseBrowserClient()
      const { data, error: qError } = await supabase
        .from('setlist_items')
        .select('id')
        .eq('setlist_id', setlistId)
        .eq('song_id', songId)
        .limit(1)
        .maybeSingle()
      if (qError) throw qError
      return Boolean(data)
    } catch (e) {
      if (!isNetworkFailure(e)) throw e
      const cached = peekSetlist(setlistId)
      if (!cached) return false
      useOfflineMode().markServingLocal()
      return cached.items.some((item) => item.songId === songId || item.song.id === songId)
    }
  }

  /**
   * Ближайшие (не просроченные) сет-листы:
   * available — куда ещё можно добавить;
   * alreadyIn — где песня уже есть (показываем в пикере, без выбора).
   */
  async function listUpcomingSetlistsForSong(songId: string) {
    const today = localTodayKey()
    const all = await fetchSetlists()
    const upcoming = all
      .filter((s) => s.serviceDate >= today)
      .slice()
      .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate))
    if (!upcoming.length) return { available: [] as typeof upcoming, alreadyIn: [] as typeof upcoming }
    const flags = await Promise.all(upcoming.map((s) => songInSetlist(s.id, songId)))
    const available = upcoming.filter((_, i) => !flags[i])
    const alreadyIn = upcoming.filter((_, i) => flags[i])
    return { available, alreadyIn }
  }

  async function addSongToSetlist(
    setlistId: string,
    songId: string,
    key: string | null = null,
  ) {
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
        ...(useWorkspaceStore().baktishtStyle ? { chord_sheet_key: key } : { key }),
      })
      .select('*, songs(*)')
      .single()
    if (qError) throw qError

    const row = data as SetlistItemJoinRow
    if (!row.songs) throw new Error('Песня не найдена')

    bumpSetlistsRevision()
    return {
      ...mapSetlistItem(row),
      song: mapSong(row.songs),
    } satisfies SetlistItemWithSong
  }

  async function updateItemKey(itemId: string, key: string | null) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase
      .from('setlist_items')
      .update(useWorkspaceStore().baktishtStyle ? { chord_sheet_key: key } : { key })
      .eq('id', itemId)
    if (qError) throw qError
    bumpSetlistsRevision()
  }

  async function removeItem(itemId: string) {
    assertWritable()
    const supabase = getSupabaseBrowserClient()
    const { error: qError } = await supabase.from('setlist_items').delete().eq('id', itemId)
    if (qError) throw qError
    bumpSetlistsRevision()
  }

  /** Serialize concurrent DnD so two mid-flight updates cannot collide. */
  let reorderQueue: Promise<void> = Promise.resolve()

  async function reorderItems(setlistId: string, orderedIds: string[]) {
    assertWritable()
    const run = async () => {
      const supabase = getSupabaseBrowserClient()
      const { error: rpcError } = await supabase.rpc('reorder_setlist_items', {
        p_setlist_id: setlistId,
        p_ordered_ids: orderedIds,
      })
      if (rpcError) throw rpcError
      bumpSetlistsRevision()
    }
    const next = reorderQueue.then(run, run)
    reorderQueue = next.then(
      () => undefined,
      () => undefined,
    )
    await next
  }

  return {
    setlists,
    loading,
    error,
    upcoming,
    peekSetlist,
    fetchSetlists,
    getUpcoming,
    getSetlist,
    createSetlist,
    updateSetlist,
    deleteSetlist,
    publishSetlist,
    resendSetlistNotify,
    songInSetlist,
    listUpcomingSetlistsForSong,
    addSongToSetlist,
    updateItemKey,
    removeItem,
    reorderItems,
  }
}
