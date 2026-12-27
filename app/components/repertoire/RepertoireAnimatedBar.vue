<script setup lang="ts">
import { usePreferredReducedMotion } from '@vueuse/core'

const props = defineProps<{
  percent: number
  lead?: boolean
}>()

const reduced = usePreferredReducedMotion()
const ready = ref(false)

/** Всегда с 0 на mount — remount через pulse epoch даёт повтор анимации. */
const shown = ref(0)

function applyTarget() {
  shown.value = Math.max(0, Math.min(100, props.percent))
}

watch(
  () => props.percent,
  () => {
    if (ready.value) applyTarget()
  },
)

onMounted(() => {
  if (reduced.value === 'reduce' || props.percent < 0.05) {
    ready.value = true
    applyTarget()
    return
  }

  // Кадр без transition на 0, затем цель — плавный morph.
  requestAnimationFrame(() => {
    ready.value = true
    requestAnimationFrame(applyTarget)
  })
})
</script>

<template>
  <span
    class="pulse-anim-bar"
    :class="{
      'pulse-anim-bar--lead': lead,
      'pulse-anim-bar--ready': ready && reduced !== 'reduce',
    }"
    :style="{ transform: `scaleX(${shown / 100})` }"
  />
</template>

<style scoped>
.pulse-anim-bar {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: color-mix(in srgb, var(--app-accent) 55%, var(--app-muted));
  transform-origin: left center;
  will-change: transform;
}

.pulse-anim-bar--lead {
  background: var(--app-accent);
}

.pulse-anim-bar--ready {
  transition: transform 1.1s cubic-bezier(0.22, 1, 0.36, 1);
}

@media (prefers-reduced-motion: reduce) {
  .pulse-anim-bar--ready {
    transition: none;
  }
}
</style>
