/**
 * Фейд у краёв скролл-трека (как у AppSegmentedControl / Daylo).
 * Накладки на родителе, а не mask-image — в Telegram WebView маска ломает отрисовку.
 */
export function useScrollEdgeFade(axis: 'x' | 'y' = 'x') {
  const trackEl = ref<HTMLElement | null>(null)
  const fadeStart = ref(false)
  const fadeEnd = ref(false)

  function updateEdges() {
    const track = trackEl.value
    if (!track) {
      fadeStart.value = false
      fadeEnd.value = false
      return
    }
    if (axis === 'y') {
      const max = track.scrollHeight - track.clientHeight
      if (max <= 1) {
        fadeStart.value = false
        fadeEnd.value = false
        return
      }
      const top = track.scrollTop
      fadeStart.value = top > 1
      fadeEnd.value = top < max - 1
      return
    }
    const max = track.scrollWidth - track.clientWidth
    if (max <= 1) {
      fadeStart.value = false
      fadeEnd.value = false
      return
    }
    const left = track.scrollLeft
    fadeStart.value = left > 1
    fadeEnd.value = left < max - 1
  }

  let resizeObserver: ResizeObserver | null = null
  let mutationObserver: MutationObserver | null = null

  function detach() {
    resizeObserver?.disconnect()
    resizeObserver = null
    mutationObserver?.disconnect()
    mutationObserver = null
  }

  function attach(track: HTMLElement) {
    detach()
    updateEdges()
    resizeObserver = new ResizeObserver(() => {
      updateEdges()
    })
    resizeObserver.observe(track)
    mutationObserver = new MutationObserver(() => {
      updateEdges()
    })
    mutationObserver.observe(track, { childList: true, subtree: true })
  }

  watch(
    trackEl,
    (track) => {
      if (track) {
        attach(track)
      } else {
        detach()
        fadeStart.value = false
        fadeEnd.value = false
      }
    },
    { flush: 'post' },
  )

  onBeforeUnmount(detach)

  return {
    trackEl,
    /** @deprecated use fadeStart — left for axis=x */
    fadeLeft: fadeStart,
    /** @deprecated use fadeEnd — right for axis=x */
    fadeRight: fadeEnd,
    fadeTop: fadeStart,
    fadeBottom: fadeEnd,
    fadeStart,
    fadeEnd,
    updateEdges,
  }
}
