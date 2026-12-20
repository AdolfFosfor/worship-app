<script setup lang="ts">
import type { ChartBar } from '~~/shared/types'
import { splitBarMeasures } from '~/utils/music/chart'
import { chordToRoman } from '~/utils/music/roman'

const props = withDefaults(
  defineProps<{
    bar: ChartBar
    romanOn?: boolean
    songKey?: string | null
    keyPrefix?: string
  }>(),
  {
    romanOn: false,
    songKey: null,
    keyPrefix: '',
  },
)

const measures = computed(() => splitBarMeasures(props.bar.items))
const barEl = ref<HTMLElement | null>(null)
/** На переносе закрываем строку `|`, иначе такт выглядит оборванным. */
const wrapEnd = ref<boolean[]>([])

function displayChord(symbol: string) {
  if (!props.romanOn) return symbol
  return chordToRoman(symbol, props.songKey || 'C')
}

function itemKey(id: string) {
  return props.keyPrefix ? `${props.keyPrefix}${id}` : id
}

function readWrapEnds(): boolean[] {
  const root = barEl.value
  if (!root) return []
  const nodes = [...root.querySelectorAll<HTMLElement>(':scope > .chord-stage__measure')]
  return nodes.map((node, i) => {
    const next = nodes[i + 1]
    if (!next) return false
    return next.getBoundingClientRect().top - node.getBoundingClientRect().top > 2
  })
}

function sameFlags(a: boolean[], b: boolean[]) {
  return a.length === b.length && a.every((flag, i) => flag === b[i])
}

let wrapSyncing = false

async function syncWrapEnds() {
  if (wrapSyncing) return
  wrapSyncing = true
  try {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      const next = readWrapEnds()
      if (sameFlags(next, wrapEnd.value)) return
      wrapEnd.value = next
    }
  } finally {
    wrapSyncing = false
  }
}

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  void syncWrapEnds()
  if (!barEl.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(() => {
    void syncWrapEnds()
  })
  resizeObserver.observe(barEl.value)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

watch(
  () => [props.bar, props.romanOn, props.songKey, measures.value.length] as const,
  () => {
    void syncWrapEnds()
  },
)
</script>

<template>
  <div ref="barEl" class="chord-stage__bar">
    <div
      v-for="(measure, mi) in measures"
      :key="itemKey(measure.key)"
      class="chord-stage__measure"
    >
      <span
        v-if="mi === 0"
        class="chord-stage__pipe"
        aria-hidden="true"
      >
        <span class="chord-stage__chip-rule" />
      </span>
      <span
        v-else-if="measure.leadPipe"
        class="chord-stage__chip chord-stage__chip--annotation chord-stage__chip--pipe"
        aria-hidden="true"
      >
        <span class="chord-stage__chip-rule" />
      </span>
      <template v-if="measure.items.length">
        <span
          v-for="item in measure.items"
          :key="itemKey(item.id)"
          class="chord-stage__chip"
          :class="
            item.kind === 'annotation'
              ? 'chord-stage__chip--annotation'
              : 'chord-stage__chip--chord'
          "
        >
          <template v-if="item.kind === 'chord'">
            {{ displayChord(item.symbol) }}
            <small v-if="item.duration" class="chord-stage__beats">{{ item.duration.beats }}</small>
          </template>
          <template v-else>{{ item.text }}</template>
        </span>
      </template>
      <span
        v-else-if="mi === 0 && !bar.items.length"
        class="chord-stage__empty"
      >·</span>
      <span
        v-if="mi === measures.length - 1 || wrapEnd[mi]"
        class="chord-stage__pipe"
        aria-hidden="true"
      >
        <span class="chord-stage__chip-rule" />
      </span>
    </div>
  </div>
</template>

<style scoped>
.chord-stage__bar {
  --stage-chip-min-h: calc(1.85rem * var(--stage-content));

  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: max(0.22rem, calc(0.3rem * var(--stage-chrome)));
  row-gap: max(0.18rem, calc(0.25rem * var(--stage-chrome)));
  width: fit-content;
  max-width: 100%;
  min-height: calc(var(--stage-chip-min-h) + max(0.22rem, calc(0.3rem * var(--stage-chrome))));
  padding: max(0.1rem, calc(0.15rem * var(--stage-chrome))) max(0.14rem, calc(0.2rem * var(--stage-chrome)));
  border-radius: var(--app-radius);
  background: color-mix(in srgb, var(--app-surface) 45%, transparent);
  box-sizing: border-box;
}

/* Такт — цельный wrap-элемент: на новую строку уходит вместе с | */
.chord-stage__measure {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  column-gap: max(0.22rem, calc(0.3rem * var(--stage-chrome)));
  row-gap: max(0.18rem, calc(0.25rem * var(--stage-chrome)));
  width: max-content;
  max-width: 100%;
}

.chord-stage__pipe {
  position: relative;
  flex-shrink: 0;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  min-width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  height: var(--stage-chip-min-h);
  min-height: var(--stage-chip-min-h);
  margin: 0;
  border-radius: var(--app-radius-sm);
  background: var(--chart-pipe-bg);
}

.chord-stage__chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: var(--stage-chip-min-h);
  padding: max(0.12rem, calc(0.2rem * var(--stage-chrome))) max(0.35rem, calc(0.5rem * var(--stage-chrome)));
  border-radius: var(--app-radius-sm);
  font-size: calc(var(--app-text-lg) * var(--stage-content));
  font-weight: 750;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.chord-stage__chip--chord {
  color: var(--app-ink);
  background: var(--app-surface);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--app-ink) 8%, transparent);
}

.chord-stage__chip--annotation {
  color: var(--chart-annotation-ink);
  background: var(--chart-annotation-bg);
  font-size: 0.85em;
  font-weight: 700;
  line-height: 1;
}

.chord-stage__chip--pipe {
  position: relative;
  width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  min-width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  padding: 0;
  box-shadow: none;
  font-size: 0;
  line-height: 0;
  color: transparent;
  background: var(--chart-pipe-bg);
}

.chord-stage__chip-rule {
  position: absolute;
  top: 0.3rem;
  bottom: 0.3rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-pipe-ink);
}

.chord-stage__empty {
  color: var(--app-faint);
  font-weight: 600;
  padding-inline: 0.35rem;
}

.chord-stage__beats {
  margin-left: 0.15em;
  font-size: 0.65em;
  font-weight: 700;
  opacity: 0.6;
  vertical-align: super;
}
</style>
