<script setup lang="ts">
withDefaults(
  defineProps<{
    title?: string
    /** Липкий заголовок секции при скролле */
    sticky?: boolean
  }>(),
  { title: undefined, sticky: false },
)
</script>

<template>
  <section
    class="app-section"
    :class="{ 'app-section--sticky': sticky && title }"
  >
    <h2 v-if="title" class="app-section__title">{{ title }}</h2>
    <slot />
  </section>
</template>

<style scoped>
.app-section--sticky {
  --app-section-sticky-title: 1.85rem;
}

.app-section--sticky > .app-section__title {
  position: sticky;
  top: 0;
  z-index: 3;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  min-height: var(--app-section-sticky-title);
  margin: 0;
  padding-block: 0.35rem;
  background: color-mix(in srgb, var(--app-bg) 92%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

/* Отступ под липкий заголовок, чтобы строки не прятались */
.app-section--sticky :deep(.app-list-cards > .swipe-delete),
.app-section--sticky :deep(.app-list-cards > .app-list-row) {
  scroll-margin-top: var(--app-section-sticky-title);
}
</style>
