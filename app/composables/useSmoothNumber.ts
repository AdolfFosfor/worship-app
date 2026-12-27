import { usePreferredReducedMotion } from '@vueuse/core'

/** Мягкий ease-out: быстрый старт, спокойный финиш. */
function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3
}

/**
 * Плавно ведёт display к target всегда от текущего кадра.
 * Стартуем с 0, чтобы первая загрузка тоже анимировалась «из нуля».
 */
export function useSmoothNumber(target: MaybeRefOrGetter<number>, durationMs = 1100) {
  const reduced = usePreferredReducedMotion()
  const display = ref(0)

  let raf = 0
  let from = 0
  let to = 0
  let startedAt = 0

  function stop() {
    if (!raf) return
    cancelAnimationFrame(raf)
    raf = 0
  }

  function tick(now: number) {
    const progress = Math.min(1, (now - startedAt) / durationMs)
    display.value = from + (to - from) * easeOutCubic(progress)
    if (progress < 1) {
      raf = requestAnimationFrame(tick)
      return
    }
    display.value = to
    raf = 0
  }

  function go(next: number) {
    const n = Number.isFinite(next) ? next : 0
    stop()
    from = display.value
    to = n
    if (reduced.value === 'reduce' || Math.abs(to - from) < 0.001) {
      display.value = to
      return
    }
    startedAt = performance.now()
    raf = requestAnimationFrame(tick)
  }

  watch(() => toValue(target), go)
  onMounted(() => go(toValue(target)))
  onBeforeUnmount(stop)

  return computed(() => Math.round(display.value))
}
