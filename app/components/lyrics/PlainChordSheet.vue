<script setup lang="ts">
import { parsePlainSheet } from '~/utils/music/plainChordSheet'

const props = defineProps<{
  text: string
}>()

const lines = computed(() => parsePlainSheet(props.text))
</script>

<template>
  <pre class="plain-sheet"><template v-for="(line, index) in lines" :key="index"><span v-for="(segment, sIndex) in line.segments" :key="sIndex" :class="{ 'plain-sheet__chord': segment.chord }">{{ segment.text }}</span>{{ index < lines.length - 1 ? '\n' : '' }}</template></pre>
</template>

<style scoped>
.plain-sheet {
  margin: 0;
  padding: var(--app-page-inline);
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  font-family:
    ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: calc(0.875rem * var(--stage-content, 1));
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--app-ink);
}

.plain-sheet__chord {
  color: var(--app-accent-text);
  font-weight: 700;
}
</style>
