import { init, initData } from '@tma.js/sdk-vue'
import { applyTelegramDevMock } from '~/utils/telegram/devMock'
import { applyTelegramTheme } from '~/utils/telegram/applyTheme'
import { lockPortraitOrientation } from '~/utils/telegram/lockPortraitOrientation'
import { hasUrlLaunchParams } from '~/utils/telegram/launchParams'
import {
  clearSessionLaunch,
  hasTelegramTransport,
  persistLaunchParamsInUrl,
  prepareTelegramLaunchParams,
} from '~/utils/telegram/launchParamsCache'

export default defineNuxtPlugin(() => {
  const isMocked = useState('telegram-mocked', () => false)
  let disposeMock: (() => void) | undefined

  const urlLaunch = hasUrlLaunchParams()

  // Stale launchParams must not beat URL Telegram params
  // or a fresh browser mock (owner vs fkidway vs sandbox).
  if (urlLaunch || !hasTelegramTransport()) clearSessionLaunch()

  // WebView после сворачивания часто открывается без hash — вернуть launch params до init.
  prepareTelegramLaunchParams()

  if (!hasTelegramTransport()) {
    const realLaunch = urlLaunch || hasUrlLaunchParams()
    disposeMock = applyTelegramDevMock(realLaunch)
    // Real launch params from Telegram → not a dev stub session.
    isMocked.value = !realLaunch
  }

  try {
    init()
    initData.restore()
  } catch (e) {
    // Не валим boot: UnknownEnvError / битый launchParams оставляли вечный splash в TMA.
    console.warn('[telegram] init failed', e)
  }

  prepareTelegramLaunchParams()
  persistLaunchParamsInUrl()
  useRouter().afterEach(persistLaunchParamsInUrl)

  const disposeTheme = applyTelegramTheme()
  const unlockOrientation = lockPortraitOrientation()

  import.meta.hot?.dispose(() => {
    unlockOrientation()
    disposeTheme()
    disposeMock?.()
  })
})
