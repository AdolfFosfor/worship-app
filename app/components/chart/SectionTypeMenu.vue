<script setup lang="ts">
import type { SectionType } from '~~/shared/types'
import { PICKABLE_SECTION_TYPES, sectionAccent } from '~/utils/music/chart/types'

const props = defineProps<{
  anchor: { top: number; left: number } | null
  current: SectionType | null | undefined
  /** Selector of the trigger that toggles the menu itself. */
  trigger: string
}>()

const emit = defineEmits<{
  pick: [type: SectionType]
  close: []
}>()

const { t } = useAppLocale()

useEventListener(
  document,
  'pointerdown',
  (event: PointerEvent) => {
    if (!props.anchor) return
    const target = event.target as Element | null
    if (target?.closest?.(`.section-type-menu, ${props.trigger}`)) return
    emit('close')
  },
  true,
)

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!props.anchor || event.key !== 'Escape') return
  event.preventDefault()
  emit('close')
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="anchor"
      class="section-type-menu"
      role="menu"
      :aria-label="t('chart.sectionTypeMenu')"
      :style="{ top: `${anchor.top}px`, left: `${anchor.left}px` }"
    >
      <button
        v-for="type in PICKABLE_SECTION_TYPES"
        :key="type"
        type="button"
        class="section-type-menu__item"
        :class="{ 'section-type-menu__item--on': current === type }"
        :style="{ '--type-accent': sectionAccent(type) }"
        role="menuitemradio"
        :aria-checked="current === type"
        @click="emit('pick', type)"
      >
        <span class="section-type-menu__dot" aria-hidden="true" />
        <span>{{ t(`chart.section.${type}`) }}</span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.section-type-menu {
  position: fixed;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  gap: 0.1rem;
  width: min(10.5rem, calc(100vw - 1rem));
  padding: 0.3rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-ink);
  box-shadow: var(--app-shadow-soft);
}

.section-type-menu__item {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  width: 100%;
  min-height: 2.1rem;
  padding: 0.35rem 0.55rem;
  border: 0;
  border-radius: var(--app-radius);
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}

.section-type-menu__item:hover,
.section-type-menu__item:active {
  background: var(--app-hover);
}

.section-type-menu__item--on {
  background: color-mix(in srgb, var(--type-accent) 14%, transparent);
}

.section-type-menu__dot {
  width: 0.45rem;
  height: 0.45rem;
  flex-shrink: 0;
  border-radius: var(--app-radius-full);
  background: var(--type-accent);
}
</style>
