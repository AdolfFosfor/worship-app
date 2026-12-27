<script setup lang="ts">
/**
 * Фейд у краёв скролл-трека (как у AppSegmentedControl / Daylo).
 * Накладки на родителе, а не mask-image — в Telegram WebView маска ломает отрисовку.
 */
const props = withDefaults(
  defineProps<{
    axis?: 'x' | 'y'
    trackClass?: string
    role?: string
    label?: string
  }>(),
  { axis: 'x', trackClass: undefined, role: undefined, label: undefined },
)

const trackEl = ref<HTMLElement | null>(null)
const { fadeStart, fadeEnd, updateEdges } = useScrollEdges(trackEl, () => props.axis === 'y')

const prefix = computed(() => (props.axis === 'y' ? 'app-v-scroll-fade' : 'app-h-scroll-fade'))
const rootClass = computed(() => {
  const [start, end] = props.axis === 'y' ? ['top', 'bottom'] : ['left', 'right']
  return [
    prefix.value,
    {
      [`${prefix.value}--${start}`]: fadeStart.value,
      [`${prefix.value}--${end}`]: fadeEnd.value,
    },
  ]
})

useResizeObserver(trackEl, updateEdges)
useMutationObserver(trackEl, updateEdges, { childList: true, subtree: true })
onMounted(updateEdges)
</script>

<template>
  <div :class="rootClass">
    <div
      ref="trackEl"
      :class="[`${prefix}__track`, trackClass]"
      :role="role"
      :aria-label="label"
    >
      <slot />
    </div>
  </div>
</template>
