import { initData, useSignal } from '@tma.js/sdk-vue'
import { readTelegramInitDataRaw, waitForTelegramInitData } from '~/utils/telegram/launchParamsCache'

/**
 * Telegram Mini App helpers.
 * Outside Telegram the client plugin applies a mock env with stub initData.
 */
export function useTelegramApp() {
  const isMocked = useState('telegram-mocked', () => false)
  return {
    /** True when running in a real Telegram client (not the local browser mock). */
    isTelegramEnvironment: computed(() => !isMocked.value),
    isMocked,
    user: useSignal(initData.user),
    getInitDataRaw: readTelegramInitDataRaw,
    waitForInitDataRaw: waitForTelegramInitData,
  }
}
