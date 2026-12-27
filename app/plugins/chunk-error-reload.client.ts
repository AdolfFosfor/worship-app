import { sessionStore } from '~/utils/storage'

/**
 * Один безопасный reload при битом чанке после деплоя.
 * Без этого (и при закэшированном HTML в Telegram) Nuxt может крутить reload бесконечно.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const KEY = 'worship:chunk-reload'

  nuxtApp.hook('app:chunkError', () => {
    const last = Number(sessionStore.get(KEY) || 0)
    const now = Date.now()
    // Не чаще одного раза в минуту на вкладку / WebView.
    if (last && now - last < 60_000) return

    sessionStore.set(KEY, String(now))

    reloadNuxtApp({
      persistState: true,
      ttl: 60_000,
    })
  })
})
