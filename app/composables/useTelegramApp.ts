import { initData, retrieveRawInitData, themeParams, useSignal } from '@tma.js/sdk-vue'
import {
  readTelegramInitDataRawWithSdk,
  waitForTelegramInitData,
} from '~/utils/telegram/launchParamsCache'

/**
 * Telegram Mini App helpers.
 * Outside Telegram the client plugin applies a mock env with stub initData.
 */
export function useTelegramApp() {
  const isMocked = useState('telegram-mocked', () => false)
  const user = useSignal(initData.user)
  const isDark = useSignal(themeParams.isDark)

  const getInitDataRaw = () => {
    if (!import.meta.client) return undefined
    return readTelegramInitDataRawWithSdk(() => retrieveRawInitData() || undefined)
  }

  return {
    /** True when running in a real Telegram client (not the local browser mock). */
    isTelegramEnvironment: computed(() => import.meta.client && !isMocked.value),
    isMocked,
    isDark,
    user,
    /**
     * Prefer `tgWebAppData` from the launch URL — Telegram refreshes it on open,
     * while `retrieveRawInitData()` / sessionStorage can stay stale for a day+.
     * After сворачивания hash и sessionStorage часто пустые — тогда берём кэш.
     */
    getInitDataRaw,
    waitForInitDataRaw: (timeoutMs?: number) => waitForTelegramInitData(getInitDataRaw, timeoutMs),
  }
}
