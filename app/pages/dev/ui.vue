<script setup lang="ts">
/** Старый адрес песочницы — теперь это вкладка dev-режима. */
definePageMeta({
  middleware: () => {
    useDevMode().tab.value = 'ui'
    return navigateTo('/dev', { replace: true })
  },
})
</script>

<template>
  <div />
</template>
