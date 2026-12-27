import { initData, shareURL } from '@tma.js/sdk-vue'
import { sessionStore } from '~/utils/storage'

const PENDING_INVITE_KEY = 'worship-pending-invite'
const CONSUMED_INVITE_KEY = 'worship-consumed-invite'

/** Native Telegram invite links (startapp) + one-shot start_param consumption. */
export function useInviteShare() {
  const config = useRuntimeConfig()
  const telegram = useTelegramApp()
  const { t } = useAppLocale()

  const botUsername = computed(() => String(config.public.telegramBotUsername || '').replace(/^@/, '').trim())

  /** Share via Telegram native sheet (Mini App) or t.me/share fallback. */
  function shareInvite(code: string, teamName?: string | null) {
    const invite = code.trim().toUpperCase()
    if (!botUsername.value || !invite) throw new Error(t('common.genericError'))
    // Deep link into the bot Main Mini App with invite code as start_param.
    const link = `https://t.me/${botUsername.value}?startapp=${invite}`
    const text = t('invite.shareText', { name: teamName?.trim() || t('members.title') })

    if (telegram.isTelegramEnvironment.value && shareURL.isAvailable()) {
      shareURL(link, text)
      return
    }
    const params = new URLSearchParams({ url: link, text })
    window.open(`https://t.me/share/url?${params}`, '_blank', 'noopener,noreferrer')
  }

  /** Capture start_param once per session so invite is not reopened forever. */
  function capturePendingInviteFromStartParam() {
    let code: string | undefined
    try {
      code = initData.startParam()?.trim()
    } catch {
      return
    }
    if (code && sessionStore.get(CONSUMED_INVITE_KEY) !== code) sessionStore.set(PENDING_INVITE_KEY, code)
  }

  function takePendingInvite(): string | undefined {
    const code = sessionStore.get(PENDING_INVITE_KEY)?.trim()
    if (!code) return undefined
    sessionStore.remove(PENDING_INVITE_KEY)
    sessionStore.set(CONSUMED_INVITE_KEY, code)
    return code
  }

  return { botUsername, shareInvite, capturePendingInviteFromStartParam, takePendingInvite }
}
