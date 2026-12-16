import { init, initData } from '@tma.js/sdk-vue'
import { applyTelegramDevMock } from '~/utils/telegram/devMock'
import { applyTelegramTheme } from '~/utils/telegram/applyTheme'
import { lockPortraitOrientation } from '~/utils/telegram/lockPortraitOrientation'
import { hasUrlLaunchParams } from '~/utils/telegram/readLaunchTheme'
import {
  hasTelegramTransport,
  persistLaunchParamsInUrl,
  prepareTelegramLaunchParams,
} from '~/utils/telegram/launchParamsCache'

export default defineNuxtPlugin(() => {
  const isMocked = useState('telegram-mocked', () => false)
  let disposeMock: (() => void) | undefined

  // WebView после сворачивания часто открывается без hash — вернуть launch params до init.
  prepareTelegramLaunchParams()

  const urlLaunch = hasUrlLaunchParams()

  // Stale browser mock in sessionStorage must not beat real Telegram params from the URL.
  if (urlLaunch) {
    try {
      sessionStorage.removeItem('tapps/launchParams')
    } catch {
      // ignore
    }
    prepareTelegramLaunchParams()
  }

  if (!hasTelegramTransport()) {
    disposeMock = applyTelegramDevMock({ transportOnly: urlLaunch || hasUrlLaunchParams() })
    // Real launch params from Telegram → not a dev stub session.
    isMocked.value = !(urlLaunch || hasUrlLaunchParams())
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

  const router = useRouter()
  router.afterEach(() => {
    persistLaunchParamsInUrl()
  })

  const disposeTheme = applyTelegramTheme()
  const unlockOrientation = lockPortraitOrientation()

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      unlockOrientation()
      disposeTheme()
      disposeMock?.()
    })
  }
})
