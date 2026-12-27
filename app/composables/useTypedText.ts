import { prefersReducedMotion } from '~/utils/dom'

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

/** Печатная смена текста: общий префикс сохраняем, хвост стираем и допечатываем. */
export function useTypedText(source: MaybeRefOrGetter<string>, fast: MaybeRefOrGetter<boolean>) {
  const displayed = ref(toValue(source))
  let generation = 0

  watch(
    () => toValue(source),
    async (next) => {
      const my = ++generation
      const prev = displayed.value
      if (prev === next) return
      if (prefersReducedMotion()) {
        displayed.value = next
        return
      }

      const scale = toValue(fast) ? 0.5 : 1
      let shared = 0
      const max = Math.min(prev.length, next.length)
      while (shared < max && prev[shared] === next[shared]) shared += 1

      for (let i = prev.length; i > shared; i -= 1) {
        if (my !== generation) return
        displayed.value = prev.slice(0, i - 1)
        await sleep(14 * scale)
      }
      for (let i = shared; i < next.length; i += 1) {
        if (my !== generation) return
        displayed.value = next.slice(0, i + 1)
        await sleep(22 * scale)
      }
      if (my === generation) displayed.value = next
    },
  )

  return { displayed, isTyping: computed(() => displayed.value !== toValue(source)) }
}
