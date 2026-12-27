/** Есть ли скрытый контент у краёв скролл-трека. */
export function useScrollEdges(track: Ref<HTMLElement | null>, vertical: MaybeRefOrGetter<boolean> = false) {
  const fadeStart = ref(false)
  const fadeEnd = ref(false)

  function updateEdges() {
    const el = track.value
    if (!el) return
    const y = toValue(vertical)
    const max = y ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth
    const pos = y ? el.scrollTop : el.scrollLeft
    fadeStart.value = max > 1 && pos > 1
    fadeEnd.value = max > 1 && pos < max - 1
  }

  useEventListener(track, 'scroll', updateEdges, { passive: true })
  return { fadeStart, fadeEnd, updateEdges }
}

/** Классы вертикального фейда для скролл-трека, который остаётся в потоке. */
export function useFlowScrollFade(track: Ref<HTMLElement | null>) {
  const { fadeStart, fadeEnd, updateEdges } = useScrollEdges(track, true)
  useResizeObserver(track, updateEdges)
  useMutationObserver(track, updateEdges, { childList: true, subtree: true })
  return computed(() => ({
    'app-v-scroll-fade': true,
    'app-v-scroll-fade--flow': true,
    'app-v-scroll-fade--top': fadeStart.value,
    'app-v-scroll-fade--bottom': fadeEnd.value,
  }))
}
