<script setup lang="ts">
defineProps<{
  tempo?: string | null
  meter?: string | null
}>()
</script>

<template>
  <div v-if="tempo || meter" class="app-fact-row" role="group">
    <span v-if="tempo" class="app-fact app-fact--bpm">{{ tempo }}</span>
    <span v-if="meter" class="app-fact app-fact--meter">{{ meter }}</span>
  </div>
</template>
