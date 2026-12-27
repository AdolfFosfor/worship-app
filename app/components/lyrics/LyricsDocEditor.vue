<script setup lang="ts">
import type { ChordChart, SectionType, SongLyricsDoc } from '~~/shared/types'
import { PICKABLE_SECTION_TYPES, sectionStyle } from '~/utils/music/chart/types'
import {
  addLyricBlock,
  addLyricLine,
  duplicateLyricBlock,
  lyricsBlockDisplayTitle,
  moveLyricBlock,
  removeLyricBlock,
  removeLyricLine,
  setLyricBlockType,
  setLyricLineText,
} from '~/utils/music/lyrics'
import { icons } from '~/utils/icons'

const { t } = useAppLocale()
const { requireDanger } = useAppConfirm()
const haptics = useHaptics()
const { sectionLabel, swipeActions, typeMenu, toggleTypeMenu, closeTypeMenu } = useSectionEditor()

const props = defineProps<{
  modelValue: SongLyricsDoc
  chart?: ChordChart | null
  title?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [doc: SongLyricsDoc]
  'edit-plain': []
}>()

const dragId = ref<string | null>(null)
const dropIndex = ref<number | null>(null)
let dragArmed: { blockId: string; x: number; y: number } | null = null
let suppressBadgeClick = false
let longPressTimer: ReturnType<typeof setTimeout> | null = null

const typeMenuCurrent = computed(() =>
  props.modelValue.blocks.find((b) => b.id === typeMenu.value?.id)?.type,
)

function commit(doc: SongLyricsDoc) {
  emit('update:modelValue', doc)
}

function blockTitle(blockId: string) {
  return lyricsBlockDisplayTitle(props.modelValue.blocks, blockId)
}

function onAddBlock(type: SectionType) {
  commit(addLyricBlock(props.modelValue, type, props.chart))
}

function onSwipeAction(blockId: string, actionId: string) {
  if (actionId === 'duplicate') {
    commit(duplicateLyricBlock(props.modelValue, blockId))
    haptics.impact('medium')
  } else if (actionId === 'delete') {
    requireDanger({
      title: t('lyrics.deleteBlockConfirmTitle'),
      message: t('lyrics.deleteBlockConfirmMessage', { title: blockTitle(blockId) }),
      accept: () => commit(removeLyricBlock(props.modelValue, blockId)),
    })
  }
}

function onBadgeClick(event: MouseEvent, blockId: string) {
  if (suppressBadgeClick) {
    suppressBadgeClick = false
    return
  }
  toggleTypeMenu(event, blockId)
}

function pickType(type: SectionType) {
  if (typeMenu.value) commit(setLyricBlockType(props.modelValue, typeMenu.value.id, type, props.chart))
  closeTypeMenu()
}

function autosize(el: HTMLTextAreaElement) {
  el.style.height = 'auto'
  el.style.height = `${Math.max(28, el.scrollHeight)}px`
}

function onLineFocus(event: FocusEvent) {
  autosize(event.target as HTMLTextAreaElement)
}

function onLineInput(blockId: string, lineId: string, event: Event) {
  const el = event.target as HTMLTextAreaElement
  commit(setLyricLineText(props.modelValue, blockId, lineId, el.value))
  autosize(el)
}

function focusLine(blockId: string, index: number) {
  void nextTick(() => {
    const inputs = document.querySelectorAll<HTMLTextAreaElement>(`[data-lyric-line-input][data-block-id="${blockId}"]`)
    inputs[index]?.focus()
  })
}

function onLineKeydown(blockId: string, lineId: string, index: number, event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    commit(addLyricLine(props.modelValue, blockId, lineId))
    focusLine(blockId, index + 1)
    return
  }
  if (event.key === 'Backspace' && (event.target as HTMLTextAreaElement).value === '') {
    event.preventDefault()
    const block = props.modelValue.blocks.find((b) => b.id === blockId)
    if (!block || block.lines.length <= 1) return
    commit(removeLyricLine(props.modelValue, blockId, lineId))
    focusLine(blockId, Math.max(0, index - 1))
  }
}

function clearLongPress() {
  if (longPressTimer) clearTimeout(longPressTimer)
  longPressTimer = null
}

function beginDrag(blockId: string) {
  if (dragId.value) return
  clearLongPress()
  closeTypeMenu()
  suppressBadgeClick = true
  dragId.value = blockId
  dropIndex.value = null
  haptics.grab()
  document.documentElement.classList.add('app-drag-active')
}

function startBlockDrag(blockId: string, e: PointerEvent) {
  if (e.button !== 0) return
  ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  clearLongPress()
  suppressBadgeClick = false
  dragArmed = { blockId, x: e.clientX, y: e.clientY }
  longPressTimer = setTimeout(() => beginDrag(blockId), 320)
}

function updateDropAt(clientY: number) {
  const nodes = [...document.querySelectorAll<HTMLElement>('[data-drop-lyric-block]')]
  const idx = nodes.findIndex((node) => {
    const rect = node.getBoundingClientRect()
    return clientY < rect.top + rect.height / 2
  })
  const next = idx < 0 ? nodes.length : idx
  if (dropIndex.value != null && dropIndex.value !== next) haptics.tick()
  dropIndex.value = next
}

function onBadgePointerMove(e: PointerEvent) {
  if (!dragArmed || dragId.value) return
  if (Math.hypot(e.clientX - dragArmed.x, e.clientY - dragArmed.y) < 8) return
  beginDrag(dragArmed.blockId)
  updateDropAt(e.clientY)
}

function resetDrag() {
  clearLongPress()
  dragArmed = null
  if (!dragId.value) return
  dragId.value = null
  dropIndex.value = null
  document.documentElement.classList.remove('app-drag-active')
}

function onPointerUp(e: PointerEvent) {
  const id = dragId.value
  if (id) updateDropAt(e.clientY)
  const to = dropIndex.value
  resetDrag()
  if (!id || to == null) return
  const from = props.modelValue.blocks.findIndex((b) => b.id === id)
  commit(moveLyricBlock(props.modelValue, id, to))
  if (to !== from && to !== from + 1) haptics.drop()
  else haptics.impact('soft')
}

useEventListener(
  window,
  'pointermove',
  (e: PointerEvent) => {
    if (!dragId.value) return
    e.preventDefault()
    updateDropAt(e.clientY)
  },
  { passive: false },
)
useEventListener(window, 'pointerup', (e: PointerEvent) => {
  if (dragId.value) onPointerUp(e)
})
useEventListener(window, 'pointercancel', resetDrag)

onBeforeUnmount(resetDrag)
</script>

<template>
  <div class="lyrics-editor" :class="{ 'lyrics-editor--dragging': Boolean(dragId) }">
    <div class="lyrics-editor__toolbar">
      <h3 v-if="title" class="lyrics-editor__title">{{ title }}</h3>
      <button type="button" class="lyrics-editor__plain" @click="emit('edit-plain')">
        <AppIcon :name="icons.documentText" size="1rem" />
        {{ t('lyrics.editPlain') }}
      </button>
    </div>

    <div class="lyrics-editor__add">
      <button
        v-for="type in PICKABLE_SECTION_TYPES"
        :key="type"
        type="button"
        class="lyrics-editor__add-pill"
        @click="onAddBlock(type)"
      >
        + {{ sectionLabel(type) }}
      </button>
    </div>

    <div v-if="!modelValue.blocks.length" class="lyrics-editor__empty">
      <p>{{ t('lyrics.emptyBlocks') }}</p>
      <button type="button" class="lyrics-editor__empty-btn" @click="onAddBlock('verse')">
        {{ t('common.create') }}
      </button>
    </div>

    <div v-else class="lyrics-editor__score">
      <SwipeDeleteRow
        v-for="(block, blockIndex) in modelValue.blocks"
        :key="block.id"
        :disabled="Boolean(dragId)"
        :end-actions="swipeActions"
        @action="onSwipeAction(block.id, $event)"
      >
        <section
          class="lyrics-editor__block"
          :class="{
            'lyrics-editor__block--dragging': dragId === block.id,
            'lyrics-editor__block--drop-before': dropIndex === blockIndex,
            'lyrics-editor__block--drop-after':
              dropIndex === modelValue.blocks.length && blockIndex === modelValue.blocks.length - 1,
          }"
          data-drop-lyric-block
          :style="sectionStyle(block.type)"
        >
          <header class="lyrics-editor__head">
            <button
              type="button"
              class="lyrics-editor__badge"
              :aria-label="t('lyrics.moveBlock')"
              aria-haspopup="menu"
              @pointerdown.stop="startBlockDrag(block.id, $event)"
              @pointermove="onBadgePointerMove"
              @pointerup="onPointerUp"
              @click="onBadgeClick($event, block.id)"
            >
              <span class="lyrics-editor__dot" aria-hidden="true" />
              <span>{{ blockTitle(block.id) }}</span>
            </button>
          </header>

          <div class="lyrics-editor__lines">
            <textarea
              v-for="(line, lineIndex) in block.lines"
              :key="line.id"
              class="lyrics-editor__line"
              rows="1"
              data-lyric-line-input
              :data-block-id="block.id"
              :value="line.text"
              :placeholder="t('lyrics.linePlaceholder')"
              @focus="onLineFocus"
              @input="onLineInput(block.id, line.id, $event)"
              @keydown="onLineKeydown(block.id, line.id, lineIndex, $event)"
            />
            <button
              type="button"
              class="lyrics-editor__add-line"
              @click="commit(addLyricLine(modelValue, block.id))"
            >
              <AppIcon :name="icons.plus" size="0.95rem" />
              {{ t('lyrics.addLine') }}
            </button>
          </div>
        </section>
      </SwipeDeleteRow>
    </div>

    <SectionTypeMenu
      :anchor="typeMenu"
      :current="typeMenuCurrent"
      trigger=".lyrics-editor__badge"
      @pick="pickType"
      @close="closeTypeMenu"
    />
  </div>
</template>

<style scoped>
.lyrics-editor {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.lyrics-editor--dragging,
.lyrics-editor--dragging * {
  cursor: grabbing !important;
  user-select: none;
}

.lyrics-editor__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-2);
}

.lyrics-editor__title {
  margin: 0;
  font-size: 0.95rem;
  font-weight: 700;
}

.lyrics-editor__plain {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  border: 0;
  background: transparent;
  color: var(--app-accent-text);
  font: inherit;
  font-size: 0.82rem;
  font-weight: 650;
  cursor: pointer;
  padding: 0.2rem 0;
}

.lyrics-editor__add {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.lyrics-editor__add-pill {
  border: 0;
  border-radius: var(--app-radius-full);
  padding: 0.28rem 0.65rem;
  background: var(--app-hover);
  color: var(--app-ink);
  font: inherit;
  font-size: 0.72rem;
  font-weight: 650;
  cursor: pointer;
}

.lyrics-editor__empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-2);
  padding: var(--app-space-3);
  border-radius: var(--app-radius-lg);
  background: var(--app-hover);
}

.lyrics-editor__empty p {
  margin: 0;
  color: var(--app-muted);
  font-size: 0.9rem;
}

.lyrics-editor__empty-btn {
  border: 0;
  border-radius: var(--app-radius);
  padding: 0.45rem 0.85rem;
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

.lyrics-editor__score {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
}

.lyrics-editor__block {
  border-radius: 12px;
  border-left: 3px solid var(--section-accent);
  background: var(--section-wash);
  padding: 0.55rem 0.7rem 0.7rem;
}

.lyrics-editor__block--dragging {
  opacity: 0.55;
}

.lyrics-editor__block--drop-before {
  box-shadow: inset 0 2px 0 var(--section-accent);
}

.lyrics-editor__block--drop-after {
  box-shadow: inset 0 -2px 0 var(--section-accent);
}

.lyrics-editor__head {
  margin-bottom: 0.35rem;
}

.lyrics-editor__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  cursor: grab;
  padding: 0.1rem 0;
  touch-action: none;
}

.lyrics-editor__dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: var(--app-radius-full);
  background: var(--section-accent);
}

.lyrics-editor__lines {
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

.lyrics-editor__line {
  width: 100%;
  min-height: 1.75rem;
  resize: none;
  overflow: hidden;
  border: 0;
  border-radius: 8px;
  padding: 0.35rem 0.45rem;
  background: color-mix(in srgb, var(--app-surface) 72%, transparent);
  color: var(--app-ink);
  font: inherit;
  font-size: 0.95rem;
  line-height: 1.35;
}

.lyrics-editor__line:focus {
  outline: none;
  box-shadow: var(--app-focus-ring);
}

.lyrics-editor__add-line {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  align-self: flex-start;
  border: 0;
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  padding: 0.2rem 0.1rem;
}
</style>
