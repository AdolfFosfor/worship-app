const RELOAD_KEY = 'worship:shell-reload'

/** Регистрируем оболочку до входа: следующий запуск и офлайн берут HTML из кэша. */
export default defineNuxtPlugin(() => {
  if (!('serviceWorker' in navigator)) return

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
