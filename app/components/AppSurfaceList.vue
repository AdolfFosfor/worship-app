<template>
  <div class="app-surface-list">
    <slot />
  </div>
</template>

<style scoped>
.app-surface-list {
  overflow: hidden;
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
}

.app-surface-list :deep(.app-list-row:last-child)::after {
  display: none;
}

/* Сплошной список: углы клиппит оболочка, у строк radius 0 */
.app-surface-list :deep(> .swipe-delete) {
  border-radius: 0;
}

.app-surface-list :deep(> .swipe-delete .swipe-delete__action--end),
.app-surface-list :deep(> .swipe-delete .swipe-delete__action--start) {
  border-radius: 0;
}
</style>
