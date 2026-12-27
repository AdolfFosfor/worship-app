import { shellScroller } from '~/utils/dom'

const STEP = 20

/**
 * Окно DOM для длинных списков при скролле в `.app-shell__content`.
 * Данные уже в памяти — монтируем порциями у низа viewport.
 */
export function useShellRevealWindow(totalCount: MaybeRefOrGetter<number>, estimateRowPx: number) {
  const limit = ref(STEP)
  const sentinel = ref<HTMLElement | null>(null)

  const count = computed(() => Math.max(0, toValue(totalCount)))
  const hasMore = computed(() => limit.value < count.value)

  const reset = () => {
    limit.value = Math.min(STEP, count.value)
  }

  /** Дорисовать достаточно DOM под scrollTop (KeepAlive / back). */
  function ensureVisible() {
    const root = shellScroller()
    if (!root) return
    const needed = Math.ceil((root.scrollTop + (root.clientHeight || 640) * 1.35) / estimateRowPx) + STEP
    if (needed > limit.value) limit.value = Math.min(count.value, needed)
  }

  watch(
    count,
    (n, prev) => {
      if (prev == null || (n > 0 && limit.value === 0)) reset()
      else if (n < limit.value) limit.value = n
    },
    { immediate: true },
  )

  let observer: IntersectionObserver | null = null
  function bindObserver() {
    observer?.disconnect()
    observer = null
    const el = sentinel.value
    const root = shellScroller()
    if (!el || !root || !hasMore.value) return
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) limit.value = Math.min(count.value, limit.value + STEP)
      },
      { root, rootMargin: '480px 0px' },
    )
    observer.observe(el)
  }

  const sync = () => void nextTick(() => {
    ensureVisible()
    bindObserver()
  })

  watch([sentinel, hasMore], () => void nextTick(bindObserver))
  watch(useShellScrollRestoreTick(), () => void nextTick(ensureVisible))
  onMounted(sync)
  onActivated(sync)
  onBeforeUnmount(() => observer?.disconnect())

  return { limit: readonly(limit), hasMore, sentinel, reset }
}
