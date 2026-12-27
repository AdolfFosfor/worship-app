const SELECTOR = [
  'button:not(:disabled):not([aria-disabled="true"])',
  'a:is(.app-header-action, .app-cta, .app-press)',
  '[role="menuitem"]',
  '[role="tab"]',
  '[role="button"]:not([aria-disabled="true"])',
  '.app-list-row',
].join(',')

const THROTTLE_MS = 40

/** Глобальный хаптик на интерактивные тапы (кнопки, nav, chips, CTA). */
export default defineNuxtPlugin(() => {
  const { tap } = useHaptics()
  let lastAt = 0

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!(event.target instanceof Element)) return
    const hit = event.target.closest(SELECTOR)
    // Drag handles / long-press chips: свой grab в компоненте
    if (!hit || hit.closest('[data-haptic-drag]')) return

    const now = Date.now()
    if (now - lastAt < THROTTLE_MS) return
    lastAt = now
    tap()
  }, { capture: true, passive: true })
})
