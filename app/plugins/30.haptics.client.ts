const SELECTOR = [
  'button',
  'a[href]',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '.p-select',
  '.p-datepicker',
  '.p-datepicker-day',
  '.p-datepicker-month',
  '.p-datepicker-year',
  '[data-haptic]',
].join(',')

const DISABLED = ':disabled, [aria-disabled="true"], .p-disabled'

const SELECTION = [
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="radio"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[aria-pressed]',
  '.app-bottom-nav__link',
  '.p-select-option',
  '.p-datepicker-day',
  '.p-datepicker-month',
  '.p-datepicker-year',
].join(',')

const THROTTLE_MS = 40

/** Глобальный хаптик на тапы. `data-haptic` переопределяет тип отклика. */
export default defineNuxtPlugin(() => {
  const haptics = useHaptics()
  let lastAt = 0

  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!(event.target instanceof Element)) return
    const hit = event.target.closest<HTMLElement>(SELECTOR)
    if (!hit || hit.matches(DISABLED)) return
    // Свой отклик в компоненте
    if (hit.closest('[data-haptic="off"]')) return

    let kind = hit.closest<HTMLElement>('[data-haptic]')?.dataset.haptic
    if (kind === 'self') {
      if (hit.dataset.haptic !== 'self') kind = undefined
      else if (event.target !== hit) return
    }

    const now = Date.now()
    if (now - lastAt < THROTTLE_MS) return
    lastAt = now

    if (kind === 'soft' || kind === 'self') haptics.impact('soft')
    else if (kind === 'tick' || (!kind && hit.matches(SELECTION))) haptics.tick()
    else haptics.tap()
  }, { capture: true, passive: true })
})
