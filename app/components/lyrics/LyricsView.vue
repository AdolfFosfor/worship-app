<script setup lang="ts">
import type { SongLyricsDoc } from '~~/shared/types'
import { sectionStyle } from '~/utils/music/chart/types'
import { lyricsBlockDisplayTitle } from '~/utils/music/lyrics'

const props = defineProps<{
  doc: SongLyricsDoc
}>()

const blocks = computed(() =>
  props.doc.blocks.map((block) => ({
    id: block.id,
    title: lyricsBlockDisplayTitle(props.doc.blocks, block.id),
    lines: block.lines,
    style: sectionStyle(block.type),
  })),
)
</script>

<template>
  <div class="lyrics-view">
    <section v-for="block in blocks" :key="block.id" class="lyrics-view__block" :style="block.style">
      <header class="lyrics-view__head">
        <span class="lyrics-view__label">{{ block.title }}</span>
      </header>
      <div
        v-for="line in block.lines"
        :key="line.id"
        class="lyrics-view__line"
        :class="{ 'lyrics-view__line--empty': !line.text.trim() }"
      >{{ line.text || '\u00a0' }}</div>
    </section>
  </div>
</template>

<style scoped>
.lyrics-view {
  display: flex;
  flex-direction: column;
  gap: max(0.5rem, calc(0.75rem * var(--stage-chrome, 1)));
}

.lyrics-view__block {
  border-radius: 12px;
  border-left: 3px solid var(--section-accent);
  background: var(--section-wash);
  padding:
    max(0.45rem, calc(0.65rem * var(--stage-chrome, 1)))
    max(0.55rem, calc(0.75rem * var(--stage-chrome, 1)))
    max(0.5rem, calc(0.75rem * var(--stage-chrome, 1)));
}

.lyrics-view__head {
  margin-bottom: max(0.3rem, calc(0.45rem * var(--stage-chrome, 1)));
}

.lyrics-view__label {
  font-size: calc(0.75rem * var(--stage-chrome, 1));
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--p-text-muted-color);
}

.lyrics-view__line {
  margin: max(0.14rem, calc(0.25rem * var(--stage-chrome, 1))) 0;
  min-height: calc(1.6rem * var(--stage-content, 1));
  font-size: calc(1rem * var(--stage-content, 1));
  line-height: calc(1.45 * (0.92 + 0.08 * var(--stage-content, 1)));
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  touch-action: manipulation;
}

.lyrics-view__line--empty {
  opacity: 0.35;
}
</style>
