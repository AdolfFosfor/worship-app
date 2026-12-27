<script setup lang="ts">
const props = defineProps<{
  count: number
}>()

const { t } = useAppLocale()
const animated = useSmoothNumber(() => props.count)
</script>

<template>{{ t('repertoire.playsCount', { count: animated }) }}</template>
