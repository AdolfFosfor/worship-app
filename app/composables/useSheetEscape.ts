/** Escape закрывает открытый sheet. */
export function useSheetEscape(open: MaybeRefOrGetter<boolean>, onEscape: () => void) {
  useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !toValue(open)) return
    event.preventDefault()
    onEscape()
  })
}
