<script setup lang="ts">
import type { AppIconName } from '~/utils/icons'

export type AppActionMenuItem = {
  id: string
  label: string
  icon: AppIconName
  tone?: string
  danger?: boolean
  run: () => unknown
}

const open = defineModel<boolean>('open', { default: false })

defineProps<{
  label: string
  items: AppActionMenuItem[]
}>()

function pick(item: AppActionMenuItem) {
  open.value = false
  void item.run()
}
</script>

<template>
  <AppMenuSheet v-model:open="open" :label="label">
    <div class="app-action-menu" role="menu" :aria-label="label">
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        class="app-action-menu__item"
        :class="{ 'app-action-menu__item--danger': item.danger }"
        :style="item.tone ? { '--action-tone': item.tone } : undefined"
        role="menuitem"
        @click="pick(item)"
      >
        <span class="app-action-menu__icon" aria-hidden="true">
          <AppIcon :name="item.icon" :size="16" />
        </span>
        <span class="app-action-menu__label">{{ item.label }}</span>
      </button>
    </div>
  </AppMenuSheet>
</template>

<style scoped>
.app-action-menu {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.app-action-menu__item {
  --action-tone: var(--app-accent-text);

  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.25rem;
  margin: 0;
  padding: 0.65rem 0.75rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease;
}

.app-action-menu__item:hover {
  border-color: color-mix(in srgb, var(--action-tone) 36%, var(--app-border));
  background: color-mix(in srgb, var(--action-tone) 8%, var(--app-bg));
}

.app-action-menu__item:active {
  border-color: color-mix(in srgb, var(--action-tone) 44%, var(--app-border));
  background: color-mix(in srgb, var(--action-tone) 12%, var(--app-bg));
}

.app-action-menu__icon {
  display: inline-flex;
  width: 2rem;
  height: 2rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--action-tone) 16%, var(--app-surface));
  color: var(--action-tone);
}

.app-action-menu__label {
  min-width: 0;
  flex: 1;
  font-size: var(--app-text-md);
  font-weight: 650;
  letter-spacing: -0.01em;
  line-height: 1.25;
  color: var(--app-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-action-menu__item--danger .app-action-menu__label {
  color: var(--app-destructive);
}
</style>
