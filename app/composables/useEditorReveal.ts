/**
 * Центрирует элемент chart внутри .app-shell__content над клавиатурой.
 * Не компенсирует OS keyboard (это делает --app-keyboard-inset).
 */

let revealToken = 0

function readCssPx(name: string): number {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name)
  return Number.parseFloat(raw) || 0
}

export function useEditorReveal() {
  function revealElement(el: Element | null | undefined) {
    if (!(el instanceof HTMLElement)) return
    const scroller = document.querySelector<HTMLElement>('.app-shell__content')
    if (!scroller) return

    const token = ++revealToken
    requestAnimationFrame(() => {
      if (token !== revealToken) return

      const chartKb = readCssPx('--chart-kb-inset')
      const kb = readCssPx('--app-keyboard-inset')
      const ctaEl = chartKb > 0 ? document.querySelector<HTMLElement>('.song-form-cta') : null
      const ctaH = ctaEl ? Math.round(ctaEl.getBoundingClientRect().height) : 0
      const bandTop = 12
      const bandBottom = window.innerHeight - (Math.max(chartKb, kb) + ctaH + 12)
      if (bandBottom - bandTop < 80) return

      const rect = el.getBoundingClientRect()
      scroller.scrollTop += (rect.top + rect.bottom) / 2 - (bandTop + bandBottom) / 2
    })
  }

  return { revealElement }
}
