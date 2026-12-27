const AXIS_LOCK = 8
const DISMISS_PX = 36
const DISMISS_VELOCITY = 0.45
const DOWN_RUBBER = 18
const SWIPING = 'p-toast-message--swiping'

const transition = (ms: number) => `transform ${ms}ms var(--app-ease), opacity ${ms}ms var(--app-ease)`

/**
 * Свайп вверх по PrimeVue Toast → закрыть (как баннеры iOS).
 * Крестик остаётся; жест не трогает статичную фикстуру /dev/ui.
 */
export function useToastSwipeDismiss() {
  const haptics = useHaptics()
  useEventListener(document, 'pointerdown', (down: PointerEvent) => {
    if (down.pointerType === 'mouse' && down.button !== 0) return
    if (!(down.target instanceof Element) || down.target.closest('.p-toast-close-button')) return
    const msg = down.target.closest<HTMLElement>('.p-toast:not(.ui-lab-toast-fixture) .p-toast-message')
    if (!msg) return

    const startT = performance.now()
    const listeners = new AbortController()
    let vertical = false
    let dy = 0

    const clearTransform = (animate: boolean) => {
      msg.classList.remove(SWIPING)
      msg.style.transition = animate ? transition(200) : ''
      msg.style.transform = ''
      msg.style.opacity = ''
    }

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      const rawX = e.clientX - down.clientX
      const rawY = e.clientY - down.clientY
      if (!vertical) {
        if (Math.abs(rawX) < AXIS_LOCK && Math.abs(rawY) < AXIS_LOCK) return
        if (Math.abs(rawY) < Math.abs(rawX)) {
          listeners.abort()
          return
        }
        vertical = true
        msg.classList.add(SWIPING)
        msg.style.transition = 'none'
      }
      e.preventDefault()
      // Вверх — свободно; вниз — лёгкий резиновый оттяг
      dy = rawY < 0 ? rawY : Math.min(DOWN_RUBBER, rawY * 0.35)
      const h = msg.offsetHeight || 48
      msg.style.transform = `translate3d(0, ${dy}px, 0)`
      msg.style.opacity = String(dy < 0 ? Math.max(0.25, 1 + dy / (h * 1.4)) : 1)
    }

    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      listeners.abort()
      if (!vertical) {
        clearTransform(false)
        return
      }
      const up = Math.max(0, -dy)
      const velocity = up / Math.max(16, performance.now() - startT)
      if (up < DISMISS_PX && velocity < DISMISS_VELOCITY) {
        clearTransform(true)
        return
      }
      haptics.impact('soft')
      msg.classList.remove(SWIPING)
      msg.classList.add('p-toast-message--swipe-out')
      msg.style.transition = transition(180)
      msg.style.transform = `translate3d(0, ${-((msg.offsetHeight || 56) + 48)}px, 0)`
      msg.style.opacity = '0'
      window.setTimeout(() => {
        const btn = msg.querySelector<HTMLButtonElement>('.p-toast-close-button')
        if (btn) btn.click()
        else msg.remove()
      }, 180)
    }

    const onCancel = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return
      listeners.abort()
      clearTransform(true)
    }

    const signal = listeners.signal
    window.addEventListener('pointermove', onMove, { passive: false, signal })
    window.addEventListener('pointerup', onUp, { signal })
    window.addEventListener('pointercancel', onCancel, { signal })
    try {
      msg.setPointerCapture(down.pointerId)
    } catch {
      // ignore
    }
  })
}
