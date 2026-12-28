<script setup lang="ts">
import { NuxtLink } from '#components'
import { icons } from '~/utils/icons'

const props = defineProps<{
  icon: string
  title: string
  value?: string
  to?: string
  /** Раскрываемая строка. */
  expanded?: boolean
  action?: boolean
  disabled?: boolean
}>()

const tag = computed(() => (props.to ? NuxtLink : props.action ? 'button' : 'div'))
</script>

<template>
  <component
    :is="tag"
    :to="to"
    :type="action ? 'button' : undefined"
    :disabled="action ? disabled : undefined"
    :aria-expanded="action ? expanded : undefined"
    class="account-row"
    :class="{ 'account-row--action': to || action }"
  >
    <span class="account-row__icon">
      <AppIcon :name="icon" size="1.15rem" />
    </span>
    <span class="account-row__body">
      <span class="account-row__title">{{ title }}</span>
      <span v-if="value" class="account-row__value">{{ value }}</span>
    </span>
    <span class="account-row__trailing">
      <slot />
      <AppIcon v-if="to" :name="icons.chevronRight" class="account-row__chevron" size="1.05rem" />
      <AppIcon
        v-else-if="action"
        :name="icons.down"
        class="account-row__chevron"
        :class="{ 'account-row__chevron--up': expanded }"
        size="1.05rem"
      />
    </span>
  </component>
</template>

<style scoped>
.account-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  width: 100%;
  min-height: 3.75rem;
  padding: 0.7rem var(--app-page-inline);
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: none;
  transition: background-color var(--app-duration) var(--app-ease);
}

.account-row--action {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.account-row--action:active {
  background: color-mix(in srgb, var(--app-ink) 4%, transparent);
}

@media (hover: hover) and (pointer: fine) {
  .account-row--action:hover {
    background: color-mix(in srgb, var(--app-ink) 2.5%, transparent);
  }
}

.account-row:disabled {
  opacity: 0.55;
  cursor: default;
}

.account-row__icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2.1rem;
  height: 2.1rem;
  border-radius: var(--app-radius-sm);
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
}

.account-row__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
}

.account-row__title,
.account-row__value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-row__title {
  font-size: var(--app-text-md);
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.3;
  color: var(--app-ink);
}

.account-row__value {
  font-size: var(--app-text-sm);
  line-height: 1.35;
  color: var(--app-muted);
}

.account-row__trailing {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: var(--app-space-2);
  max-width: 45%;
  color: var(--app-muted);
}

.account-row__chevron {
  opacity: 0.5;
  transition: transform var(--app-duration) var(--app-ease);
}

.account-row__chevron--up {
  transform: rotate(180deg);
}
</style>
