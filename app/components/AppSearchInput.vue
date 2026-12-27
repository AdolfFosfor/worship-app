<script setup lang="ts">
import { icons } from '~/utils/icons'

const query = defineModel<string>({ required: true })

defineProps<{
  placeholder: string
  /** Фон страницы вместо surface — для полей внутри шитов. */
  inset?: boolean
}>()
</script>

<template>
  <div class="app-search" :class="{ 'app-search--inset': inset }">
    <AppIcon :name="icons.search" class="app-search__icon" />
    <InputText v-model="query" class="w-full" :placeholder="placeholder" />
  </div>
</template>

<style scoped>
.app-search {
  position: relative;
  flex-shrink: 0;
  width: 100%;
}

.app-search__icon {
  position: absolute;
  left: 0.9rem;
  top: 50%;
  z-index: 1;
  width: 1.1rem;
  height: 1.1rem;
  transform: translateY(-50%);
  color: var(--app-muted);
  pointer-events: none;
}

.app-search :deep(input) {
  min-height: 2.75rem;
  padding-left: 2.5rem;
  border-radius: var(--app-control-radius) !important;
}

.app-search--inset :deep(input) {
  padding-block: 0.7rem;
  border: 1px solid var(--app-border) !important;
  background: var(--app-bg) !important;
}
</style>
