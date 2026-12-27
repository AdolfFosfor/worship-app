/**
 * Visual Viewport → padding контента над OS KB.
 * Nav absolute снизу (под клавиатурой), не участвует в flex-зазоре.
 */

import { shellScroller } from '~/utils/dom'

const OPEN_PX = 60
const OVERLAY_SELECTOR = '.chart-note-sheet, .chord-kb, .app-focus-proxy, .app-bottom-sheet'
const NON_TEXT_INPUTS = new Set([
  'button',
  'checkbox',
  'radio',
  'file',
  'submit',
  'reset',
  'range',
  'color',
  'hidden',
  'image',
])

let started = false

function isEditable(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable || el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type.toLowerCase())
}

function ensureVisible(el: HTMLElement) {
  const scroller = shellScroller()
  const vv = window.visualViewport
  // Оверлеи (sheet / proxy) не внутри scroller — не крутим схему.
  if (!scroller || !vv || !scroller.contains(el)) return

  const pad = 20
  const visibleTop = vv.offsetTop + pad
  const visibleBottom = vv.offsetTop + vv.height - pad
  if (visibleBottom - visibleTop < 72) return

  const rect = el.getBoundingClientRect()
  // Целиком поле + небольшой зазор над низом видимой области.
  const needBottom = rect.bottom + 12
  const needTop = rect.top - 12

  if (needBottom > visibleBottom) {
    scroller.scrollTop += needBottom - visibleBottom
  } else if (needTop < visibleTop) {
    scroller.scrollTop -= visibleTop - needTop
  }

  const action = el
    .closest('form')
    ?.querySelector<HTMLElement>('button[type="submit"]')
  if (action) {
    const overflow = action.getBoundingClientRect().bottom + 8 - visibleBottom
    if (overflow > 0) scroller.scrollTop += overflow
  }
}

export function useKeyboardInset() {
  const open = useState('kb-inset-open', () => false)

  function apply(inset: number) {
    const root = document.documentElement
    open.value = inset > 0
    root.style.setProperty('--app-keyboard-inset', `${inset}px`)
    // Прячем nav только при реальном overlap KB. Голый focus (ПК / без soft KB)
    // не должен убирать нижнее меню.
    document.querySelector('.app-shell')?.classList.toggle('app-shell--keyboard-open', open.value)
  }

  function measure() {
    // Своя заметка: поле сверху, OS KB не должна двигать CTA / padding / кадр.
    if (
      document.documentElement.classList.contains('app-chart-note-sheet')
      || document.querySelector('.chart-note-sheet')
    ) {
      apply(0)
      if (window.scrollY || document.documentElement.scrollTop) window.scrollTo(0, 0)
      return
    }

    const vv = window.visualViewport
    if (!vv || !isEditable(document.activeElement)) {
      apply(0)
      return
    }

    // Насколько KB перекрывает низ shell (для padding). В host-shrink может быть ≈0.
    const shell = document.querySelector<HTMLElement>('.app-shell')
    const bottom = shell ? shell.getBoundingClientRect().bottom : window.innerHeight
    const overlap = Math.round(bottom - (vv.offsetTop + vv.height))
    apply(overlap >= OPEN_PX ? overlap : 0)
  }

  function start() {
    measure()
    if (started) return
    started = true

    const onVv = () => {
      measure()
      const el = document.activeElement
      if (isEditable(el) && !el.closest(OVERLAY_SELECTOR)) ensureVisible(el)
    }
    window.visualViewport?.addEventListener('resize', onVv)
    window.visualViewport?.addEventListener('scroll', onVv)
    window.addEventListener('resize', onVv)

    document.addEventListener('focusin', (event) => {
      const el = event.target
      if (!isEditable(el)) return
      measure()
      if (el.closest(OVERLAY_SELECTOR)) {
        requestAnimationFrame(measure)
        return
      }
      const settle = () => {
        measure()
        if (document.activeElement === el) ensureVisible(el)
      }
      requestAnimationFrame(() => {
        settle()
        window.setTimeout(settle, 120)
        window.setTimeout(settle, 320)
      })
    })

    document.addEventListener('focusout', () => {
      // Чуть дольше: iOS часто blur→focus при смене полей — не мигаем nav.
      window.setTimeout(measure, 160)
    })
  }

  return { open, start, measure }
}
