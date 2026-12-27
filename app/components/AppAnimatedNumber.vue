<script setup lang="ts">
const props = defineProps<{
  value: number
}>()

const display = useSmoothNumber(() => props.value)
</script>

<template>{{ display }}</template>
