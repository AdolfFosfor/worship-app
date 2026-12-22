import type { LiveEvent, LiveStampResponse } from '~~/shared/types'
import { runAppPullRefresh } from '~/composables/useAppPullRefresh'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'

const POLL_MS = 1000

function liveToastCopy(
  event: LiveEvent,
  t: (key: string, vars?: Record<string, string | number>) => string,
): { summary: string; detail: string } {
  const team = event.workspaceTitle?.trim() || t('live.teamFallback')
  const title = event.entityTitle.trim() || t('live.untitled')

  if (event.kind === 'member.added') {
    const selfJoined = event.actorName === event.entityTitle
    return {
      summary: t('live.members'),
      detail: selfJoined
        ? t('live.memberJoined', { name: event.actorName, team })
        : t('live.memberAdded', { actor: event.actorName, name: title, team }),
    }
  }

  if (event.kind === 'setlist.created') {
    return {
      summary: t('live.setlistCreated'),
      detail: t('live.setlistCreatedDetail', {
        actor: event.actorName,
        title,
        team,
      }),
    }
  }

  if (event.kind === 'setlist.song_added') {
    return {
      summary: t('live.songAddedToSetlist'),
      detail: t('live.songAddedToSetlistDetail', {
        actor: event.actorName,
        title,
        setlist: event.workspaceTitle?.trim() || t('live.setlistFallback'),
      }),
    }
  }

  if (event.kind === 'setlist.reordered') {
    return {
      summary: t('live.setlistReordered'),
      detail: t('live.setlistReorderedDetail', {
        actor: event.actorName,
        setlist: event.workspaceTitle?.trim() || title || t('live.setlistFallback'),
      }),
    }
  }

  return {
    summary: t('live.songCreated'),
    detail: t('live.songCreatedDetail', {
      actor: event.actorName,
      title,
      team,
    }),
  }
}

async function readAccessToken(): Promise<string> {
  const auth = useAuthStore()
  const supabase = getSupabaseBrowserClient()
  const { data } = await supabase.auth.getSession()
  if (data.session) auth.session = data.session
  return data.session?.access_token || auth.session?.access_token || ''
}

/**
 * Следим за stamp пользователя, в том числе пока вкладка скрыта.
 * После сохранения у другого клиента открытая страница тихо перечитывает данные,
 * а тост об изменении показывается сразу или при возврате на вкладку.
 */
export function useLiveSync() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const toast = useToast()
  const { t } = useAppLocale()
  const started = useState('worship-live-sync-started', () => false)
  const lastStamp = useState<number | null>('worship-live-sync-stamp', () => null)
  const lastEventId = useState<number | null>('worship-live-sync-event', () => null)
  const liveRevision = useState('worship-live-sync-revision', () => 0)

  let timer: ReturnType<typeof setTimeout> | null = null
  let inFlight = false
  let stopped = true
  const queuedEvents: LiveEvent[] = []

  function clearTimer() {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  function schedule(delay = POLL_MS) {
    if (stopped) return
    clearTimer()
    timer = setTimeout(() => {
      void tick()
    }, delay)
  }

  function showLiveToasts(events: LiveEvent[]) {
    for (const event of events) {
      const copy = liveToastCopy(event, t)
      toast.add({
        severity: 'info',
        summary: copy.summary,
        detail: copy.detail,
        life: 8000,
      })
    }
  }

  function flushQueuedToasts() {
    if (!import.meta.client || document.hidden || queuedEvents.length === 0) return
    showLiveToasts(queuedEvents.splice(0, queuedEvents.length))
  }

  async function refreshOpenScreen() {
    liveRevision.value += 1
    try {
      useSongsRevision().bumpSongsRevision()
    } catch {
      // ignore
    }
    try {
      useSetlistsRevision().bumpSetlistsRevision()
    } catch {
      // ignore
    }
    try {
      await workspace.loadCurrent({ quiet: true })
    } catch {
      // ignore
    }
    await runAppPullRefresh()
  }

  async function tick() {
    if (stopped) return
    if (inFlight) return
    if (!import.meta.client) {
      schedule()
      return
    }
    if (!auth.ready || !auth.isAuthenticated) {
      lastStamp.value = null
      lastEventId.value = null
      schedule()
      return
    }

    const token = await readAccessToken()
    if (!token) {
      lastStamp.value = null
      lastEventId.value = null
      schedule()
      return
    }

    inFlight = true
    try {
      const payload = await $fetch<LiveStampResponse>('/api/live/stamp', {
        query:
          lastEventId.value == null
            ? undefined
            : { afterEventId: lastEventId.value },
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
      const next = Number(payload.stamp) || 0
      const previous = lastStamp.value
      lastStamp.value = next

      const nextEventId = Number(payload.latestEventId) || 0
      if (lastEventId.value == null) {
        lastEventId.value = nextEventId
      } else {
        if (payload.events.length > 0) {
          queuedEvents.push(...payload.events)
          flushQueuedToasts()
        }
        lastEventId.value = Math.max(lastEventId.value, nextEventId)
      }

      // Первый тик тоже refresh: экран мог загрузиться до чтения stamp.
      if (previous == null || next > previous) {
        await refreshOpenScreen()
      }
    } catch {
      // Сеть/сон Mini App: следующий тик догонит.
    } finally {
      inFlight = false
      schedule()
    }
  }

  function onVisibility() {
    if (document.hidden) return
    flushQueuedToasts()
    schedule(0)
  }

  function start() {
    if (!import.meta.client || started.value) return
    started.value = true
    stopped = false
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onVisibility)
    schedule(0)
  }

  function stop() {
    stopped = true
    started.value = false
    clearTimer()
    if (!import.meta.client) return
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pageshow', onVisibility)
  }

  return { start, stop, liveRevision }
}

export function useLiveSyncRevision() {
  return useState('worship-live-sync-revision', () => 0)
}
