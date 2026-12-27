export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return target.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function shellScroller(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.app-shell__content')
}

/** LINE/PAGE → грубо в пиксели, чтобы жесты работали и на мышиных колёсах. */
export function wheelScale(event: WheelEvent, pagePx: number): number {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return 16
  return event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? pagePx : 1
}

/** Ref на PrimeVue InputText — его корень и есть <input>. */
export type InputTextRef = { $el?: HTMLInputElement } | null
