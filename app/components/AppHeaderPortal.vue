<script setup lang="ts">
/**
 * Teleport в слот shell-header.
 * KeepAlive: disabled (не v-if) уводит контент со слота без orphan DOM.
 */
const props = withDefaults(
  defineProps<{
    target: 'title' | 'subtitle'
    /** false → disabled Teleport (контент остаётся на странице, не в слоте). */
    active?: boolean
  }>(),
  { active: true },
)

const pageActive = usePageActive()
const header = useAppHeaderState()
const portalEnabled = computed(() => pageActive.value && props.active)

watch(
  portalEnabled,
  (enabled) => {
    if (enabled) return
    header.value[props.target === 'title' ? 'customTitle' : 'customSubtitle'] = false
  },
  { flush: 'sync' },
)
</script>

<template>
  <Teleport defer :disabled="!portalEnabled" :to="`[data-app-header-${target}]`">
    <slot />
  </Teleport>
</template>
