import type { LiveEvent, LiveStampResponse } from '~~/shared/types'
import { runAppPullRefresh } from '~/composables/useAppPullRefresh'
import { bearer, readAccessToken } from '~/utils/auth/accessToken'
import { useAuthStore } from '~/stores/auth'
import { useWorkspaceStore } from '~/stores/workspace'

const POLL_MS = 1000

type Translate = (key: string, vars?: Record<string, string | number>) => string

function liveToastCopy(event: LiveEvent, t: Translate): [summary: string, detail: string] {
  const context = event.workspaceTitle?.trim()
  const team = context || t('live.teamFallback')
  const title = event.entityTitle.trim() || t('live.untitled')
  const actor = event.actorName

  switch (event.kind) {
    case 'member.added':
      return [
        t('live.members'),
        actor === event.entityTitle
          ? t('live.memberJoined', { name: actor, team })
          : t('live.memberAdded', { actor, name: title, team }),
      ]
    case 'setlist.created':
      return [t('live.setlistCreated'), t('live.setlistCreatedDetail', { actor, title, team })]
    case 'setlist.song_added':
      return [
        t('live.songAddedToSetlist'),
        t('live.songAddedToSetlistDetail', { actor, title, setlist: context || t('live.setlistFallback') }),
      ]
    case 'setlist.reordered':
      return [t('live.setlistReordered'), t('live.setlistReorderedDetail', { actor, setlist: context || title })]
    default:
      return [t('live.songCreated'), t('live.songCreatedDetail', { actor, title, team })]
  }
}

export function useLiveSyncRevision() {
  return useState('worship-live-sync-revision', () => 0)
}

/**
 * Следим за stamp пользователя, в том числе пока вкладка скрыта.
 * После сохранения у другого клиента открытая страница тихо перечитывает данные,
 * а тост об изменении показывается сразу или при возврате на вкладку.
 */
export function useLiveSync() {
  const auth = useAuthStore()
  const workspace = useWorkspaceStore()
  const { notify } = useAppToast()
  const { t } = useAppLocale()
  const liveRevision = useLiveSyncRevision()

  let lastStamp: number | null = null
  let lastEventId: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight = false
  let stopped = true
  const queuedEvents: LiveEvent[] = []

  function schedule(delay = POLL_MS) {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(() => void tick(), delay)
  }

  function flushQueuedToasts() {
    if (document.hidden) return
    for (const event of queuedEvents.splice(0)) {
      const [summary, detail] = liveToastCopy(event, t)
      notify('info', summary, detail, 8000)
    }
  }

  async function refreshOpenScreen() {
    liveRevision.value += 1
    bumpAllRevisions()
    await workspace.loadCurrent({ quiet: true }).catch(() => {})
    await runAppPullRefresh()
  }

  async function tick() {
    if (stopped || inFlight) return
    inFlight = true
    try {
      const token = auth.ready && auth.isAuthenticated ? await readAccessToken() : ''
      if (!token) {
        lastStamp = null
        lastEventId = null
        return
      }

      const payload = await $fetch<LiveStampResponse>('/api/live/stamp', {
        query: lastEventId == null ? undefined : { afterEventId: lastEventId },
        headers: bearer(token),
      })
      const next = Number(payload.stamp) || 0
      const previous = lastStamp
      lastStamp = next

      const nextEventId = Number(payload.latestEventId) || 0
      if (lastEventId != null && payload.events.length) {
        queuedEvents.push(...payload.events)
        flushQueuedToasts()
      }
      lastEventId = lastEventId == null ? nextEventId : Math.max(lastEventId, nextEventId)

      // Первый тик тоже refresh: экран мог загрузиться до чтения stamp.
      if (previous == null || next > previous) await refreshOpenScreen()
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
    if (!stopped) return
    stopped = false
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onVisibility)
    schedule(0)
  }

  function stop() {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pageshow', onVisibility)
  }

  return { start, stop }
}
