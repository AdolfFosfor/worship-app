const RELOAD_KEY = 'worship:shell-reload'

/** Регистрируем оболочку до входа: следующий запуск и офлайн берут HTML из кэша. */
export default defineNuxtPlugin(() => {
  if (!('serviceWorker' in navigator)) return

  // В dev Vite отдаёт /_nuxt/ без хешей: кэш оболочки смешивает старые и новые модули.
  if (import.meta.dev) {
    void (async () => {
      const controlled = Boolean(navigator.serviceWorker.controller)
      const registrations = await navigator.serviceWorker.getRegistrations()
      await Promise.all(registrations.map((registration) => registration.unregister()))
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(
          keys.filter((key) => key.startsWith('worship-shell')).map((key) => caches.delete(key)),
        )
      }
      if (controlled) window.location.reload()
    })().catch(() => undefined)
    return
  }

  void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string; build?: string } | null
    if (data?.type !== 'worship-shell-updated' || !data.build) return
    try {
      if (sessionStorage.getItem(RELOAD_KEY) === data.build) return
      sessionStorage.setItem(RELOAD_KEY, data.build)
    } catch {
      // Без sessionStorage один reload всё равно безопаснее старой оболочки.
    }
    window.location.reload()
  })
})
