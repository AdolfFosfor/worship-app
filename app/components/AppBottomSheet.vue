<script setup lang="ts">
defineProps<{
  label: string
}>()

const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <Teleport to=".app-shell">
    <div class="app-bottom-sheet-mask" data-haptic="self" @click.self="emit('close')">
      <div class="app-bottom-sheet" role="dialog" aria-modal="true" :aria-label="label">
        <slot />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.app-bottom-sheet-mask {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: color-mix(in srgb, #000 48%, transparent);
  cursor: pointer;
}

.app-bottom-sheet {
  width: min(28rem, 100%);
  padding-top: var(--app-space-5);
  padding-bottom: calc(var(--app-space-4) + var(--app-safe-bottom));
  padding-left: max(var(--app-page-inline), var(--app-safe-left));
  padding-right: max(var(--app-page-inline), var(--app-safe-right));
  border-radius: 1.25rem 1.25rem 0 0;
  background: var(--app-surface);
  color: var(--app-ink);
  box-shadow: 0 -16px 40px color-mix(in srgb, #000 32%, transparent);
  cursor: default;
  animation: app-bottom-sheet-enter 160ms cubic-bezier(0.32, 0.72, 0, 1);
}

@media (min-width: 1100px) {
  .app-bottom-sheet {
    width: min(30rem, 100%);
  }
}

@keyframes app-bottom-sheet-enter {
  from {
    transform: translateY(100%);
  }
}
</style>
