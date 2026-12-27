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
