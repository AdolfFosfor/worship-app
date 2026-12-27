<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    name: string
    src?: string | null
    size?: string
    fontSize?: string
  }>(),
  { src: null, size: '2.5rem', fontSize: 'var(--app-text-sm)' },
)

const initials = computed(() => {
  const parts = props.name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase()
  return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase()
})
</script>

<template>
  <span class="app-avatar" :style="{ width: size, height: size, fontSize }" aria-hidden="true">
    <img v-if="src" :src="src" alt="" class="app-avatar__photo" referrerpolicy="no-referrer">
    <template v-else>{{ initials }}</template>
    <slot />
  </span>
</template>

<style scoped>
.app-avatar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: var(--app-radius-full);
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
  font-weight: 700;
  letter-spacing: 0.02em;
}

.app-avatar__photo {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  border-radius: inherit;
}
</style>
