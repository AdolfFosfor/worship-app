/**
 * Жесты shell (PTR, edge-swipe), которые нельзя начинать / продолжать
 * во время drag, sheet, диалога и т.п.
 *
 * Важно: `.app-shell--swiping` сюда НЕ входит — иначе edge-swipe гасит сам себя
 * на следующем touchmove (класс вешает layout при старте жеста).
 */
const BLOCKING_SELECTOR = [
  '.app-top-sheet',
  '.app-bottom-sheet-mask',
  /* Горизонтальный свайп уже захвачен / панель открыта */
  '.swipe-delete--dragging',
  '.swipe-delete--open',
  '.swipe-delete--start-open',
  '.p-toast-message--swiping',
  '.app-shell--keyboard-open',
  '.app-shell--chord-kb-open',
  '[data-no-edge-swipe]',
  /* Drag / reorder — по всему приложению */
  '.setlist-item--arming',
  '.setlist-item--drag',
  '.setlist-item--chosen',
  '.setlist-item--fallback',
  '.chart-editor--dragging',
].join(', ')

export function hasUiInteractionLock(): boolean {
  const { classList } = document.documentElement
  return classList.contains('setlist-drag-freeze')
    || classList.contains('app-drag-active')
    || Boolean(document.querySelector(BLOCKING_SELECTOR))
}

/** PTR: блокируем и на время edge-swipe назад. */
export function hasShellGestureLock(): boolean {
  return hasUiInteractionLock() || Boolean(document.querySelector('.app-shell--swiping'))
}
