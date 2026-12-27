<script setup lang="ts">
import Sortable from 'sortablejs'
import type {
  AnnotationPreset,
  BarItem,
  ChordChart,
  SectionType,
  SongLyricsDoc,
  TimeSignature,
} from '~~/shared/types'
import {
  ChartHistory,
  PICKABLE_SECTION_TYPES,
  addBar,
  addSection,
  barPulses,
  chartFromProgressionAndLyrics,
  createAnnotation,
  createChord,
  createEmptyChart,
  duplicateItem,
  duplicateSection,
  findBar,
  findSection,
  insertItem,
  isPlainProgression,
  isValidTimeSignature,
  moveItem,
  normalizeChordChart,
  parseLegacyChords,
  pruneEmptyBars,
  removeItem,
  removeSection,
  reorderSections,
  replaceItem,
  sectionAutoTitle,
  sectionStyle,
  setSectionType,
  swapItems,
  withChart,
} from '~/utils/music/chart'
import { icons } from '~/utils/icons'

const { t } = useAppLocale()
const haptics = useHaptics()
const { requireDanger } = useAppConfirm()
const { sectionLabel, swipeActions, typeMenu, toggleTypeMenu, closeTypeMenu } = useSectionEditor()

const props = withDefaults(
  defineProps<{
    modelValue: ChordChart | null
    legacyChords?: string | null
    /** When set, plain progression expands into one chart section per lyrics block. */
    lyricsDoc?: SongLyricsDoc | null
    /** Field label shown on one row with undo/redo. */
    title?: string | null
    /** Song meter. Known values update the chart; the editor has no own picker. */
    timeSignature?: string | null
    /** Shape-key песни — diatonic quick chords в chord-kb */
    songKey?: string | null
  }>(),
  {
    legacyChords: null,
    lyricsDoc: null,
    title: null,
    timeSignature: null,
    songKey: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: ChordChart]
}>()

const { revealElement } = useEditorReveal()
const history = new ChartHistory()
const canUndo = ref(false)
const canRedo = ref(false)
const keyboardOpen = ref(false)

type Selection = {
  sectionId: string
  barId: string
  /** Index where the next chord/annotation will be inserted. */
  insertIndex: number
  itemId?: string
}

const selected = ref<Selection | null>(null)

function songMeter(): TimeSignature {
  return isValidTimeSignature(props.timeSignature) ? props.timeSignature : '4/4'
}

/** Stable draft while parent has not yet committed chordChart (avoids new IDs every render). */
const draftChart = ref<ChordChart>(props.modelValue ?? createEmptyChart(songMeter()))

const chart = computed(() => props.modelValue ?? draftChart.value)
const hasLegacy = computed(() => Boolean(props.legacyChords?.trim()))
const showConvert = computed(() => hasLegacy.value && !props.modelValue)

const typeMenuCurrent = computed(() =>
  typeMenu.value ? findSection(chart.value, typeMenu.value.id)?.type : null,
)

type ItemRef = { sectionId: string; barId: string; itemId: string }
type DropHint = {
  sectionId: string
  barId?: string
  index: number
  /** Край чипа-цели: линия до/после */
  edge?: 'before' | 'after'
  overItemId?: string
  mode: 'insert' | 'swap'
}

const drag = ref<ItemRef | null>(null)
const dropHint = ref<DropHint | null>(null)
const scoreEl = ref<HTMLElement | null>(null)
const sortingSections = ref(false)
const isDragging = computed(() => Boolean(drag.value) || sortingSections.value)
let sectionSortable: Sortable | null = null
let longPressTimer: ReturnType<typeof setTimeout> | null = null
let itemChipSuppressClick = false
/** Чип: ждать сдвиг / long-press, иначе клик → выбор аккорда */
let itemDragArmed: (ItemRef & { index: number; x: number; y: number }) | null = null
/** Точка pointerdown — не коммитить swap/move при почти-клике */
let itemDragOrigin = { x: 0, y: 0 }

const {
  wantsCopy: dragWantsCopy,
  isDuplicating: isDragDuplicating,
  armFromPointerEvent: armDragCopyFromPointer,
  reset: resetDragCopyModifier,
} = useCopyDragModifier(() => Boolean(drag.value))

function autoSectionTitle(sectionId: string) {
  return sectionAutoTitle(chart.value.sections, sectionId, sectionLabel)
}

function applyChart(next: ChordChart) {
  draftChart.value = next
  emit('update:modelValue', next)
  canUndo.value = history.canUndo
  canRedo.value = history.canRedo
}

function commit(next: ChordChart) {
  history.push(chart.value)
  applyChart(next)
}

function undo() {
  const prev = history.undo(chart.value)
  if (prev) applyChart(prev)
}

function redo() {
  const next = history.redo(chart.value)
  if (next) applyChart(next)
}

function ensureChart(): ChordChart {
  if (props.modelValue) draftChart.value = props.modelValue
  else emit('update:modelValue', draftChart.value)
  return draftChart.value
}

function closeKeyboard() {
  keyboardOpen.value = false
}

/** Клик вне схемы / пилюль секций / самой KB — закрыть клавиатуру (без свайпа). */
function onKeyboardOutsidePointerDown(event: PointerEvent) {
  if (!keyboardOpen.value) return
  const target = event.target
  if (!(target instanceof Element)) return
  if (
    target.closest(
      '.chord-kb-dock, .chord-kb, .chart-note-sheet, .chart-editor__score, .chart-editor__add-sections, .section-type-menu, .song-form-cta',
    )
  ) {
    return
  }
  closeKeyboard()
}

function revealSelection() {
  const sel = selected.value
  if (!sel) return
  void nextTick(() => {
    const selector = sel.itemId
      ? `[data-item-id="${sel.itemId}"]`
      : `[data-insert-slot][data-bar-id="${sel.barId}"][data-index="${sel.insertIndex}"]`
    revealElement(
      document.querySelector(selector) ?? document.querySelector(`.chart-bar[data-bar-id="${sel.barId}"]`),
    )
  })
}

watch(
  () => props.modelValue,
  (value) => {
    if (value) draftChart.value = value
  },
)

/** Keep selection barId valid after chart commits (parent may remount chart identity). */
watch(chart, (live) => {
  const sel = selected.value
  if (!sel) return
  const section = findSection(live, sel.sectionId)
  if (!section) {
    selected.value = null
    return
  }
  if (!section.bars.some((b) => b.id === sel.barId)) {
    const bar = section.bars[0]
    selected.value = bar
      ? { sectionId: section.id, barId: bar.id, insertIndex: Math.min(sel.insertIndex, bar.items.length) }
      : null
  }
})

function convertLegacy() {
  const ts = songMeter()
  const parsed =
    isPlainProgression(props.legacyChords) && props.lyricsDoc?.blocks.length
      ? chartFromProgressionAndLyrics(props.legacyChords, props.lyricsDoc, ts)
      : parseLegacyChords(props.legacyChords)
  parsed.timeSignature = ts
  history.clear()
  applyChart(parsed)
  const first = parsed.sections[0]
  const bar = first?.bars[0]
  if (first && bar) {
    selected.value = { sectionId: first.id, barId: bar.id, insertIndex: bar.items.length }
  }
}

watch(
  () => props.timeSignature,
  (ts) => {
    if (!isValidTimeSignature(ts) || chart.value.timeSignature === ts) return
    const limit = barPulses(ts)
    commit(
      withChart(chart.value, (d) => {
        d.timeSignature = ts
        // Keep sequence intact; only clamp explicit durations that no longer fit the pulse grid.
        for (const section of d.sections) {
          for (const bar of section.bars) {
            for (const item of bar.items) {
              if (item.kind === 'chord' && item.duration && item.duration.beats > limit) {
                item.duration = { ...item.duration, beats: limit }
              }
            }
          }
        }
      }),
    )
  },
)

function select(next: Selection) {
  ensureChart()
  selected.value = next
  keyboardOpen.value = true
}

/** Hide empty CTA once user started inserting into this section. */
function sectionShowsEmptyCta(section: ChordChart['sections'][number]) {
  if (!section.bars.length) return true
  if (selected.value?.sectionId === section.id) return false
  return section.bars.every((b) => b.items.length === 0)
}

function startFirstBar(sectionId: string) {
  const live = ensureChart()
  let bar = findSection(live, sectionId)?.bars[0]
  if (!bar) {
    const next = addBar(live, sectionId)
    commit(next)
    bar = findSection(next, sectionId)?.bars[0]
  }
  if (bar) select({ sectionId, barId: bar.id, insertIndex: 0 })
}

function onAddSection(type: SectionType) {
  const next = addSection(chart.value, type)
  commit(next)
  const section = next.sections.at(-1)
  const bar = section?.bars[0]
  if (section && bar) select({ sectionId: section.id, barId: bar.id, insertIndex: 0 })
}

/** Уходя с секции — выкидываем оставшиеся пустые такты. */
watch(
  () => selected.value?.sectionId ?? null,
  (nextId, prevId) => {
    if (!prevId || prevId === nextId || isDragging.value) return
    const section = findSection(chart.value, prevId)
    if (section && section.bars.length > 1 && section.bars.some((b) => !b.items.length)) {
      commit(pruneEmptyBars(chart.value, prevId))
    }
  },
)

function confirmRemoveSection(sectionId: string) {
  requireDanger({
    title: t('chart.deleteSectionConfirmTitle'),
    message: t('chart.deleteSectionConfirmMessage', { title: autoSectionTitle(sectionId) }),
    accept: () => {
      commit(removeSection(chart.value, sectionId))
      if (selected.value?.sectionId === sectionId) selected.value = null
    },
  })
}

function onSectionSwipeAction(sectionId: string, actionId: string) {
  if (actionId === 'duplicate') {
    commit(duplicateSection(chart.value, sectionId))
    haptics.impact('medium')
  } else if (actionId === 'delete') {
    confirmRemoveSection(sectionId)
  }
}

function pickSectionType(type: SectionType) {
  if (typeMenu.value) commit(setSectionType(chart.value, typeMenu.value.id, type))
  closeTypeMenu()
}

function selectInsert(sectionId: string, barId: string, insertIndex: number) {
  select({ sectionId, barId, insertIndex })
}

/** Move insert caret like iOS spacebar trackpad (±1 slot, across bars at edges). */
function moveCaret(delta: number) {
  const sel = selected.value
  if (!sel || !delta) return
  const section = findSection(chart.value, sel.sectionId)
  if (!section) return
  let barIdx = section.bars.findIndex((b) => b.id === sel.barId)
  if (barIdx < 0) return
  let index = sel.insertIndex + delta
  let bar = section.bars[barIdx]!

  while (index < 0 && barIdx > 0) {
    bar = section.bars[--barIdx]!
    index = bar.items.length + index + 1
  }
  while (index > bar.items.length && barIdx < section.bars.length - 1) {
    index -= bar.items.length + 1
    bar = section.bars[++barIdx]!
  }
  selected.value = {
    sectionId: sel.sectionId,
    barId: bar.id,
    insertIndex: Math.max(0, Math.min(bar.items.length, index)),
  }
  if (bar.id !== sel.barId || selected.value.insertIndex !== sel.insertIndex || sel.itemId) haptics.tick()
}

function selectItem({ sectionId, barId, itemId }: ItemRef, index: number) {
  select({ sectionId, barId, insertIndex: index + 1, itemId })
}

function onItemChipClick(sectionId: string, barId: string, itemId: string, index: number) {
  if (itemChipSuppressClick) {
    itemChipSuppressClick = false
    return
  }
  selectItem({ sectionId, barId, itemId }, index)
}

function placeItem(item: BarItem) {
  const base = chart.value
  const sel = selected.value
  if (sel?.itemId) {
    commit(replaceItem(base, sel.sectionId, sel.barId, sel.itemId, item))
    selected.value = { ...sel, itemId: item.id }
    return
  }
  const section = (sel && findSection(base, sel.sectionId)) || base.sections[0]
  const bar = (sel && section?.bars.find((b) => b.id === sel.barId)) || section?.bars[0]
  if (!section || !bar) return
  const insertIndex = sel?.insertIndex ?? bar.items.length
  commit(insertItem(base, section.id, bar.id, item, insertIndex))
  selected.value = { sectionId: section.id, barId: bar.id, insertIndex: insertIndex + 1 }
}

function onChord(symbol: string) {
  placeItem(createChord(symbol))
}

function onAnnotation(text: string, preset?: AnnotationPreset) {
  placeItem(createAnnotation(text, preset))
}

/** Backspace: выделенный чип или элемент сразу перед кареткой */
function onKeyboardBackspace() {
  const sel = selected.value
  if (!sel) return
  const items = findBar(chart.value, sel.sectionId, sel.barId)?.items ?? []
  const index = sel.itemId ? items.findIndex((i) => i.id === sel.itemId) : sel.insertIndex - 1
  const item = items[index]
  if (!item) return
  commit(removeItem(chart.value, sel.sectionId, sel.barId, item.id))
  selected.value = { sectionId: sel.sectionId, barId: sel.barId, insertIndex: index }
  haptics.warning()
}

const canKeyboardBackspace = computed(() => {
  const sel = selected.value
  return Boolean(sel && (sel.itemId || sel.insertIndex > 0))
})

function clearLongPress() {
  if (longPressTimer) clearTimeout(longPressTimer)
  longPressTimer = null
}

function updateItemDropHintAt(clientX: number, clientY: number) {
  if (!drag.value) return
  const target = document.elementFromPoint(clientX, clientY)
  if (!target) return
  const sectionDrop = target.closest<HTMLElement>('[data-drop-section]')
  if (sectionDrop?.dataset.sectionId) {
    dropHint.value = {
      sectionId: sectionDrop.dataset.sectionId,
      barId: sectionDrop.dataset.barId || undefined,
      index: 0,
      mode: 'insert',
    }
    return
  }
  const bar = target.closest<HTMLElement>('[data-drop-bar]')
  if (bar) dropHint.value = itemDropHintFromBar(bar, clientX, clientY, drag.value.itemId)
}

function beginItemDrag() {
  const armed = itemDragArmed
  if (!armed || drag.value) return
  itemDragArmed = null
  itemDragOrigin = { x: armed.x, y: armed.y }
  drag.value = { sectionId: armed.sectionId, barId: armed.barId, itemId: armed.itemId }
  haptics.grab()
}

function startItemDrag(
  sectionId: string,
  barId: string,
  itemId: string,
  index: number,
  e: PointerEvent,
) {
  if (e.button !== 0) return
  // Не preventDefault — иначе клик выбора не приходит
  clearLongPress()
  // Без setPointerCapture: ⌥+drag на macOS отменяет capture и рвёт pointer-поток
  resetDragCopyModifier()
  armDragCopyFromPointer(e)
  itemChipSuppressClick = false
  itemDragArmed = { sectionId, barId, itemId, index, x: e.clientX, y: e.clientY }

  // Touch: long-press → drag; мышь — только после сдвига ≥8px
  if (e.pointerType === 'touch') {
    longPressTimer = setTimeout(beginItemDrag, 320)
  }
}

/** Короткий тап по чипу без сдвига → выбрать аккорд */
function finishArmedItemTap() {
  const armed = itemDragArmed
  clearLongPress()
  itemDragArmed = null
  resetDragCopyModifier()
  if (!armed) return
  selectItem(armed, armed.index)
  itemChipSuppressClick = true
}

function destroySectionSortable() {
  sectionSortable?.destroy()
  sectionSortable = null
}

function setupSectionSortable() {
  if (sortingSections.value) return
  destroySectionSortable()
  if (!scoreEl.value || chart.value.sections.length < 2) return

  sectionSortable = Sortable.create(scoreEl.value, {
    animation: 200,
    direction: 'vertical',
    handle: '.chart-section__handle',
    draggable: '.chart-section-swipe',
    ghostClass: 'chart-section-swipe--ghost',
    chosenClass: 'chart-section-swipe--chosen',
    dragClass: 'chart-section-swipe--drag',
    forceFallback: true,
    fallbackOnBody: true,
    fallbackClass: 'chart-section-swipe--fallback',
    fallbackTolerance: 4,
    delay: 0,
    touchStartThreshold: 4,
    scroll: true,
    bubbleScroll: true,
    scrollSensitivity: 48,
    scrollSpeed: 14,
    forceAutoScrollFallback: true,
    onChoose: () => {
      haptics.grab()
    },
    onStart: () => {
      sortingSections.value = true
      closeTypeMenu()
      dropHint.value = null
      document.documentElement.classList.add('app-drag-active')
    },
    onChange: () => {
      haptics.tick()
    },
    onEnd: (evt) => {
      sortingSections.value = false
      document.documentElement.classList.remove('app-drag-active')
      if (evt.oldIndex == null || evt.newIndex == null || evt.oldIndex === evt.newIndex) {
        haptics.impact('soft')
        return
      }

      const orderedIds = Array.from(
        scoreEl.value?.querySelectorAll<HTMLElement>(':scope > .chart-section-swipe') ?? [],
      )
        .map((el) => el.dataset.sectionId)
        .filter((id): id is string => Boolean(id))

      const prev = chart.value.sections
      if (orderedIds.length === prev.length && orderedIds.every((id, i) => id === prev[i]!.id)) return

      commit(reorderSections(chart.value, orderedIds))
      haptics.drop()
    },
  })
}

watch(
  () => {
    const h = dropHint.value
    return h ? `${h.sectionId}:${h.barId ?? ''}:${h.index}:${h.edge ?? ''}:${h.mode}` : null
  },
  (next) => {
    if (drag.value && next) haptics.tick()
  },
)

function itemDropHintFromBar(
  bar: HTMLElement,
  clientX: number,
  clientY: number,
  dragItemId: string,
): DropHint {
  const sectionId = bar.dataset.sectionId!
  const barId = bar.dataset.barId!
  const chips = [...bar.querySelectorAll<HTMLElement>('[data-drop-item]')]
    .filter((c) => c.dataset.itemId && c.dataset.itemId !== dragItemId)
    .map((c) => ({
      id: c.dataset.itemId!,
      index: Number(c.dataset.itemIndex ?? 0),
      rect: c.getBoundingClientRect(),
    }))
  if (!chips.length) return { sectionId, barId, index: 0, mode: 'insert' }

  /*
   * Wrap: чипы разных строк делят один clientX. Сначала берём строку под
   * пальцем (Y), иначе верхняя строка всегда перехватывает drop.
   */
  const midY = (r: DOMRect) => (r.top + r.bottom) / 2
  const yPad = 10
  let row = chips.filter(({ rect }) => clientY >= rect.top - yPad && clientY <= rect.bottom + yPad)
  if (!row.length) {
    const nearest = chips.reduce((a, b) =>
      Math.abs(clientY - midY(b.rect)) < Math.abs(clientY - midY(a.rect)) ? b : a,
    )
    const rowMid = midY(nearest.rect)
    const rowTol = Math.max(nearest.rect.height, 16) * 0.65
    row = chips.filter(({ rect }) => Math.abs(midY(rect) - rowMid) <= rowTol)
  }

  for (let i = 0; i < row.length; i++) {
    const { id, index, rect } = row[i]!
    const next = row[i + 1]
    const zoneRight = next ? (rect.right + next.rect.left) / 2 : rect.right + 48
    if (clientX > zoneRight) continue

    const rel = clientX - rect.left
    const hint = { sectionId, barId, overItemId: id }
    if (rel < rect.width * 0.2) return { ...hint, index, edge: 'before', mode: 'insert' }
    if (rel > rect.width * 0.8) return { ...hint, index: index + 1, edge: 'after', mode: 'insert' }
    return { ...hint, index, mode: 'swap' }
  }

  const last = row.at(-1)!
  return { sectionId, barId, index: last.index + 1, edge: 'after', overItemId: last.id, mode: 'insert' }
}

function onDragMove(e: MouseEvent) {
  if (sortingSections.value || (!itemDragArmed && !drag.value)) return
  armDragCopyFromPointer(e)
  if (itemDragArmed && Math.hypot(e.clientX - itemDragArmed.x, e.clientY - itemDragArmed.y) >= 8) {
    beginItemDrag()
  }
  updateItemDropHintAt(e.clientX, e.clientY)
}

function onPointerCancel(e: PointerEvent) {
  if (sortingSections.value) return
  if (itemDragArmed) {
    clearLongPress()
    itemDragArmed = null
    resetDragCopyModifier()
    return
  }
  // ⌥: cancel без цели — ждём mouseup; с целью — коммитим сразу
  if (dropHint.value) finishDrag(e)
}

function onMouseDragUp(e: MouseEvent) {
  if (itemDragArmed) finishArmedItemTap()
  else finishDrag(e)
}

function onPointerUp(e: PointerEvent) {
  if (sortingSections.value) return
  if (itemDragArmed) {
    // Мышь: selection через mouseup/click; touch — здесь
    if (e.pointerType !== 'mouse') finishArmedItemTap()
    return
  }
  finishDrag(e)
}

function dropItem(from: ItemRef, hint: DropHint): boolean {
  let base = chart.value
  let toBarId = hint.barId
  if (!toBarId) {
    if (!findSection(base, hint.sectionId)?.bars.length) base = addBar(base, hint.sectionId)
    toBarId = findSection(base, hint.sectionId)?.bars[0]?.id
  }
  if (!toBarId) return false
  const to = { sectionId: hint.sectionId, barId: toBarId, index: hint.index }
  const slot = { sectionId: to.sectionId, barId: to.barId }

  if (dragWantsCopy.value) {
    const next = duplicateItem(base, from, to)
    commit(next)
    const copy = findBar(next, to.sectionId, to.barId)?.items[to.index]
    selected.value = { ...slot, insertIndex: to.index + 1, itemId: copy?.id }
    return true
  }

  if (hint.mode === 'swap') {
    if (!hint.overItemId) return false
    const next = swapItems(base, from, { ...slot, itemId: hint.overItemId })
    commit(next)
    const idx = findBar(next, to.sectionId, to.barId)?.items.findIndex((i) => i.id === from.itemId) ?? -1
    selected.value = { ...slot, insertIndex: idx >= 0 ? idx + 1 : to.index }
    return true
  }

  if (from.sectionId === to.sectionId && from.barId === to.barId) {
    const fromIdx = findBar(base, from.sectionId, from.barId)?.items.findIndex((i) => i.id === from.itemId) ?? -1
    if (fromIdx === to.index || fromIdx + 1 === to.index) return false
  }
  commit(moveItem(base, from, to))
  selected.value = { ...slot, insertIndex: to.index + 1 }
  return true
}

function finishDrag(e: MouseEvent) {
  const from = drag.value
  if (!from) return

  clearLongPress()
  itemDragArmed = null

  // Финальная точка + модификаторы с события отпускания
  armDragCopyFromPointer(e)
  // Почти-клик после long-press: не пересчитывать drop → не swap
  if (Math.hypot(e.clientX - itemDragOrigin.x, e.clientY - itemDragOrigin.y) < 8) {
    dropHint.value = null
  } else {
    updateItemDropHintAt(e.clientX, e.clientY)
  }

  if (dropHint.value && dropItem(from, dropHint.value)) {
    haptics.drop()
  } else {
    // Long-press без сдвига / drop без изменений → выбрать чип
    const idx = findBar(chart.value, from.sectionId, from.barId)?.items.findIndex((i) => i.id === from.itemId) ?? -1
    if (idx >= 0) selectItem(from, idx)
  }
  itemChipSuppressClick = true
  drag.value = null
  dropHint.value = null
  resetDragCopyModifier()
}

function onKeydown(e: KeyboardEvent) {
  const meta = e.metaKey || e.ctrlKey
  const key = e.key.toLowerCase()
  if (meta && key === 'z' && !e.shiftKey) {
    e.preventDefault()
    undo()
  } else if (meta && (key === 'y' || (key === 'z' && e.shiftKey))) {
    e.preventDefault()
    redo()
  } else if ((e.key === 'Backspace' || e.key === 'Delete') && selected.value) {
    const el = e.target as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
    e.preventDefault()
    onKeyboardBackspace()
  }
}

function isInsertActive(barId: string, index: number) {
  const sel = selected.value
  return keyboardOpen.value && Boolean(sel) && !sel!.itemId && sel!.barId === barId && sel!.insertIndex === index
}

function isDropOnItem(itemId: string, edge: 'before' | 'after') {
  const h = dropHint.value
  return h?.mode === 'insert' && h.overItemId === itemId && h.edge === edge
}

function isDropSwap(itemId: string) {
  return dropHint.value?.mode === 'swap' && dropHint.value.overItemId === itemId
}

watch(
  () => (keyboardOpen.value ? selected.value : null),
  (sel) => {
    if (sel) revealSelection()
  },
)

onMounted(() => {
  if (!props.modelValue) {
    if (!hasLegacy.value) ensureChart()
    return
  }
  const collapsed = normalizeChordChart(props.modelValue)
  if (!collapsed) return
  draftChart.value = collapsed
  if (props.modelValue.sections.some((s) => s.bars.length !== 1)) emit('update:modelValue', collapsed)
})

watch(
  [
    scoreEl,
    // Membership only — порядок меняет Sortable mid-drag
    () => chart.value.sections.map((s) => s.id).sort().join(','),
  ],
  async () => {
    await nextTick()
    setupSectionSortable()
  },
)

useEventListener(window, 'pointermove', onDragMove, { passive: true })
useEventListener(window, 'pointerup', onPointerUp)
useEventListener(window, 'pointercancel', onPointerCancel)
// Fallback: если pointer-поток умер на ⌥ — mouse* всё ещё идут
useEventListener(window, 'mousemove', onDragMove, { passive: true, capture: true })
useEventListener(window, 'mouseup', onMouseDragUp, { capture: true })
useEventListener(window, 'keydown', onKeydown)
useEventListener(document, 'pointerdown', onKeyboardOutsidePointerDown, true)

onBeforeUnmount(() => {
  clearLongPress()
  destroySectionSortable()
  document.documentElement.classList.remove('app-drag-active')
  document.documentElement.style.setProperty('--chart-kb-inset', '0px')
})
</script>

<template>
  <div
    class="chart-editor"
    :class="{
      'chart-editor--kb-open': keyboardOpen,
      'chart-editor--dragging': isDragging,
      'chart-editor--dragging-section': sortingSections,
      'chart-editor--duplicating': isDragDuplicating,
    }"
  >
    <div class="chart-editor__chrome">
      <span v-if="title" class="chart-editor__title">{{ title }}</span>
      <div class="chart-editor__history">
        <button type="button" :disabled="!canUndo" :aria-label="t('chart.undo')" @click="undo">
          <AppIcon :name="icons.undo" size="1rem" />
        </button>
        <button type="button" :disabled="!canRedo" :aria-label="t('chart.redo')" @click="redo">
          <AppIcon :name="icons.redo" size="1rem" />
        </button>
      </div>
    </div>

    <AppScrollFade class="chart-editor__add-sections-fade" track-class="chart-editor__add-sections">
      <button
        v-for="type in PICKABLE_SECTION_TYPES"
        :key="type"
        type="button"
        class="chart-editor__add-pill"
        @click="onAddSection(type)"
      >
        + {{ sectionLabel(type) }}
      </button>
    </AppScrollFade>

    <div ref="scoreEl" class="chart-editor__score">
      <div v-if="!chart.sections.length" class="chart-editor__empty">
        <p class="chart-editor__empty-text">{{ t('chart.emptySections') }}</p>
        <button
          type="button"
          class="chart-editor__empty-btn"
          @click="onAddSection('verse')"
        >
          {{ t('common.create') }}
        </button>
      </div>
      <SwipeDeleteRow
        v-for="section in chart.sections"
        :key="section.id"
        class="chart-section-swipe"
        :data-section-id="section.id"
        :disabled="isDragging"
        :end-actions="swipeActions"
        @action="onSectionSwipeAction(section.id, $event)"
      >
        <section
          class="chart-section"
          :style="sectionStyle(section.type)"
        >
        <header class="chart-section__head">
          <button
            type="button"
            class="chart-section__badge"
            :aria-label="t('chart.sectionTypeAria', { title: autoSectionTitle(section.id) })"
            aria-haspopup="menu"
            @click.stop.prevent="toggleTypeMenu($event, section.id)"
          >
            <span class="chart-section__dot" aria-hidden="true" />
            <span>{{ autoSectionTitle(section.id) }}</span>
          </button>
          <button
            type="button"
            class="chart-section__handle"
            :data-haptic="chart.sections.length > 1 ? 'off' : undefined"
            :aria-label="t('chart.moveSection')"
          >
            <AppIcon :name="icons.grip" size="1rem" />
          </button>
        </header>

        <div
          v-if="sectionShowsEmptyCta(section)"
          class="chart-section__empty"
        >
          <div
            v-if="drag"
            class="chart-section__drop"
            :class="{ 'chart-section__drop--on': dropHint?.mode === 'insert' && dropHint.sectionId === section.id }"
            data-drop-section
            :data-section-id="section.id"
            :data-bar-id="section.bars[0]?.id"
          >
            {{ t('chart.addFirstBar') }}
          </div>
          <button
            v-else
            type="button"
            class="chart-bar-add chart-bar-add--first"
            @click="startFirstBar(section.id)"
          >
            {{ t('chart.addFirstBar') }}
          </button>
        </div>

        <div v-else class="chart-section__flow">
          <div
            v-for="bar in section.bars.slice(0, 1)"
            :key="bar.id"
            class="chart-bar"
            data-haptic="tap"
            :class="{
              'chart-bar--selected': selected?.barId === bar.id,
              'chart-bar--empty': !bar.items.length,
            }"
            data-drop-bar
            :data-section-id="section.id"
            :data-bar-id="bar.id"
            @click="selectInsert(section.id, bar.id, bar.items.length)"
          >
            <!--
              body + display:contents у items: полоски и чипы в одном wrap-потоке,
              закрывающая | не наезжает, а уходит за последний чип / на следующую строку.
            -->
            <div class="chart-bar__body">
              <span class="chart-bar__pipe chart-bar__pipe--start" aria-hidden="true">
                <span class="chart-chip__rule" />
              </span>

              <div
                class="chart-bar__items"
                :class="{ 'chart-bar__items--dragging': Boolean(drag) }"
              >
                <button
                  type="button"
                  class="chart-caret-slot"
                  :class="{
                    'chart-caret-slot--on': isInsertActive(bar.id, 0),
                  }"
                  data-insert-slot
                  :data-bar-id="bar.id"
                  data-index="0"
                  :aria-label="t('chart.addChord')"
                  @click.stop="selectInsert(section.id, bar.id, 0)"
                >
                  <span
                    v-if="isInsertActive(bar.id, 0)"
                    class="chart-caret"
                    aria-hidden="true"
                  />
                </button>

                <template
                  v-for="(item, itemIndex) in bar.items"
                  :key="item.id"
                >
                  <button
                    type="button"
                    class="chart-chip"
                    :class="[
                      item.kind === 'annotation' ? 'chart-chip--note' : 'chart-chip--chord',
                      {
                        'chart-chip--pipe': item.kind === 'annotation' && item.text === '|',
                        'chart-chip--selected': selected?.itemId === item.id,
                        'chart-chip--dragging': drag?.itemId === item.id,
                        'chart-chip--drop-before': isDropOnItem(item.id, 'before'),
                        'chart-chip--drop-after': isDropOnItem(item.id, 'after'),
                        'chart-chip--drop-swap': isDropSwap(item.id),
                      },
                    ]"
                    data-drop-item
                    :data-item-id="item.id"
                    :data-item-index="itemIndex"
                    @pointerdown.stop="
                      startItemDrag(
                        section.id,
                        bar.id,
                        item.id,
                        itemIndex,
                        $event,
                      )
                    "
                    @dragstart.prevent
                    @click.stop="
                      onItemChipClick(
                        section.id,
                        bar.id,
                        item.id,
                        itemIndex,
                      )
                    "
                  >
                    <template v-if="item.kind === 'chord'">
                      {{ item.symbol }}
                      <small v-if="item.duration">{{ item.duration.beats }}</small>
                    </template>
                    <span
                      v-else-if="item.text === '|'"
                      class="chart-chip__rule"
                      aria-hidden="true"
                    />
                    <template v-else>{{ item.text }}</template>
                  </button>

                  <button
                    type="button"
                    class="chart-caret-slot"
                    :class="{
                      'chart-caret-slot--on': isInsertActive(
                        bar.id,
                        itemIndex + 1,
                      ),
                    }"
                    data-insert-slot
                    :data-bar-id="bar.id"
                    :data-index="itemIndex + 1"
                    :aria-label="t('chart.insertHere')"
                    @click.stop="
                      selectInsert(section.id, bar.id, itemIndex + 1)
                    "
                  >
                    <span
                      v-if="
                        isInsertActive(bar.id, itemIndex + 1)
                      "
                      class="chart-caret"
                      aria-hidden="true"
                    />
                  </button>
                </template>
              </div>

              <span class="chart-bar__pipe chart-bar__pipe--end" aria-hidden="true">
                <span class="chart-chip__rule" />
              </span>
            </div>
          </div>
        </div>
        </section>
      </SwipeDeleteRow>
    </div>

    <div v-if="showConvert" class="chart-editor__banner">
      <p>{{ t('chart.convertAsk') }}</p>
      <button type="button" class="chart-editor__banner-btn" @click="convertLegacy">
        {{ t('chart.convert') }}
      </button>
    </div>

    <ChordKeyboard
      :open="keyboardOpen"
      :song-key="songKey"
      :can-backspace="canKeyboardBackspace"
      @close="closeKeyboard"
      @chord="onChord"
      @annotation="onAnnotation"
      @backspace="onKeyboardBackspace"
      @caret-move="moveCaret"
    />

    <SectionTypeMenu
      :anchor="typeMenu"
      :current="typeMenuCurrent"
      trigger=".chart-section__badge, .chart-section__handle"
      @pick="pickSectionType"
      @close="closeTypeMenu"
    />
  </div>
</template>

<style scoped>
.chart-editor {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.chart-editor--duplicating,
.chart-editor--duplicating * {
  cursor: copy !important;
}

.chart-editor--kb-open {
  /* Только ChordDock — viewport/OS KB не поднимаем */
  padding-bottom: calc(var(--chart-kb-inset, 0px) + var(--app-space-3));
}

.chart-editor__banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
  padding: var(--app-space-3);
  border-radius: var(--app-radius-lg);
  background: var(--app-accent-muted);
}

.chart-editor__banner p {
  margin: 0;
  font-size: var(--app-text-sm);
  font-weight: 600;
}

.chart-editor__banner-btn {
  flex-shrink: 0;
  min-height: 2rem;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 700;
  cursor: pointer;
}

.chart-editor__chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.4rem;
  min-width: 0;
}

.chart-editor__title {
  min-width: 0;
  font-size: var(--app-text-xs);
  font-weight: 650;
  color: var(--app-section-header);
}

.chart-editor__history {
  flex-shrink: 0;
  display: inline-flex;
  gap: 0.2rem;
}

.chart-editor__history button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  font-size: 1rem;
  line-height: 1;
  cursor: pointer;
}

.chart-editor__history button:disabled {
  opacity: 0.3;
  cursor: default;
}

.chart-editor__score {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  padding: 0.1rem 0;
  overflow: visible;
}

.chart-section-swipe {
  position: relative;
  border-radius: var(--app-radius-lg);
  background: transparent;
}

.chart-section-swipe :deep(.swipe-delete__content) {
  background: transparent;
}

.chart-section-swipe--ghost {
  opacity: 1;
  pointer-events: none;
}

.chart-section-swipe--ghost :deep(.chart-section) {
  border-left-color: color-mix(in srgb, var(--section-accent) 35%, transparent);
  background: color-mix(in srgb, var(--app-hover) 65%, transparent);
  box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--app-ink) 8%, transparent);
}

.chart-section-swipe--ghost :deep(.chart-section__head),
.chart-section-swipe--ghost :deep(.chart-section__flow),
.chart-section-swipe--ghost :deep(.chart-section__empty) {
  visibility: hidden;
}

.chart-section-swipe--chosen {
  z-index: 5;
}

.chart-section-swipe--drag,
.chart-section-swipe--fallback {
  cursor: grabbing;
}

/*
 * Клон под курсором: overflow visible — иначе scale/тень обрезаются.
 * Transform только на .chart-section: Sortable двигает fallback через translate.
 */
.chart-section-swipe--fallback {
  z-index: 40;
  overflow: visible;
  border-radius: var(--app-radius-lg);
  background: transparent;
  box-shadow: none;
  list-style: none;
  pointer-events: none;
  opacity: 1;
}

.chart-section-swipe--fallback :deep(.swipe-delete__content) {
  overflow: visible;
  border-radius: var(--app-radius-lg);
  background: transparent;
}

.chart-section-swipe--fallback :deep(.chart-section) {
  background: color-mix(in srgb, var(--section-wash) 55%, var(--app-surface));
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--app-ink) 7%, transparent),
    0 2px 6px color-mix(in srgb, #000 8%, transparent),
    0 12px 28px color-mix(in srgb, #000 16%, transparent),
    0 28px 56px color-mix(in srgb, #000 14%, transparent);
  transform: scale(1.045);
  transform-origin: center center;
  will-change: transform, box-shadow;
}

.chart-section-swipe--fallback :deep(.swipe-delete__panel) {
  display: none;
}

.chart-editor__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  margin: 0;
  padding: var(--app-space-3) 0.15rem;
  text-align: center;
}

.chart-editor__empty-text {
  margin: 0;
  font-size: var(--app-text-sm);
  font-weight: 550;
  color: var(--app-muted);
}

.chart-editor__empty-btn {
  min-height: 1.75rem;
  padding: 0 0.65rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-2xs);
  font-weight: 750;
  cursor: pointer;
}

.chart-editor__empty-btn:active {
  background: var(--app-press);
}

.chart-section {
  --app-nest-radius: var(--app-radius);
  --app-nest-pad: 0.5rem;
  --app-nest-inner: max(0px, calc(var(--app-nest-radius) - var(--app-nest-pad)));

  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  padding: var(--app-nest-pad) 0.75rem 0.55rem;
  border-radius: var(--app-nest-radius);
  border-left: 3px solid var(--section-accent);
  background: var(--section-wash);
  overflow: visible;
  transition:
    opacity var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.chart-section__head {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-height: 1.4rem;
}

.chart-section__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  max-width: calc(100% - 2rem);
  min-height: 1.4rem;
  padding: 0.18rem 0.7rem;
  border: 0;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--section-accent) 16%, transparent);
  color: var(--app-ink);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  cursor: pointer;
  user-select: none;
}

.chart-section__badge:hover {
  background: color-mix(in srgb, var(--section-accent) 24%, transparent);
}

.chart-section__handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  border: 0;
  border-radius: var(--app-control-radius);
  background: transparent;
  color: var(--app-muted);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-drag: none;
  flex-shrink: 0;
}

.chart-section__handle:hover {
  color: var(--app-ink);
  background: var(--app-hover);
}

.chart-section__handle:active,
.chart-editor--dragging-section .chart-section__handle {
  cursor: grabbing;
}

.chart-section__dot {
  width: 0.4rem;
  height: 0.4rem;
  flex-shrink: 0;
  border-radius: var(--app-radius-full);
  background: var(--section-accent);
}

.chart-section__flow {
  display: flex;
  flex-flow: row wrap;
  align-items: center;
  gap: 0.35rem 0.45rem;
}

.chart-bar {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: flex-start;
  width: fit-content;
  max-width: 100%;
  min-height: 2.6rem;
  padding: 0.15rem 0.15rem;
  border-radius: var(--app-nest-inner, var(--app-radius));
  cursor: text;
  transition: background-color var(--app-duration) var(--app-ease);
}

.chart-bar__body {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 0;
  /* Зазор между wrap-строками — иначе drop на нижнюю почти не поймать */
  row-gap: 0.55rem;
  min-width: 0;
  max-width: 100%;
}

.chart-bar--selected {
  background: color-mix(in srgb, var(--app-accent) 10%, transparent);
}

/* Крайние | такта — нейтральный pipe, не annotation */
.chart-bar__pipe {
  position: relative;
  flex-shrink: 0;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.15rem;
  min-width: 1.15rem;
  min-height: 2.35rem;
  height: 2.35rem;
  border-radius: var(--app-radius);
  background: var(--chart-pipe-bg);
  user-select: none;
}

.chart-bar__items {
  display: contents;
}

.chart-bar--empty .chart-bar__body {
  min-width: 1.1rem;
}

.chart-bar--empty .chart-caret-slot {
  /* contents: пустой блок всё ещё даёт слот каретки между полосками */
  min-width: 1.1rem;
}

/* DnD: слоты каретки не перехватывают drop */
.chart-bar__items--dragging .chart-caret-slot {
  pointer-events: none;
}

.chart-caret-slot {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 0.9rem;
  min-width: 0.9rem;
  height: 2.1rem;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: text;
  flex-shrink: 0;
}

.chart-caret-slot--on {
  width: 1.05rem;
  min-width: 1.05rem;
}

.chart-caret {
  display: block;
  width: 2px;
  height: 1.45rem;
  border-radius: 1px;
  background: var(--app-accent);
  animation: chart-caret-blink 1.05s steps(1) infinite;
}

@keyframes chart-caret-blink {
  0%,
  45% {
    opacity: 1;
  }
  50%,
  100% {
    opacity: 0;
  }
}

.chart-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  min-height: 2.35rem;
  padding: 0 0.7rem;
  border: 0;
  border-radius: var(--app-radius);
  font: inherit;
  font-size: var(--app-text-lg);
  font-weight: 750;
  letter-spacing: -0.02em;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-drag: none;
  transition:
    transform var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease),
    background-color var(--app-duration) var(--app-ease);
}

.chart-chip--chord {
  background: var(--app-surface);
  color: var(--app-ink);
  box-shadow: 0 0 0 1px var(--app-border);
}

.chart-chip--note {
  justify-content: center;
  background: var(--chart-annotation-bg);
  color: var(--chart-annotation-ink);
  font-size: var(--app-text-md);
  line-height: 1;
  padding-block: 0;
}

.chart-chip--pipe {
  position: relative;
  width: 1.15rem;
  min-width: 1.15rem;
  padding: 0;
  font-size: 0;
  line-height: 0;
  color: transparent;
  background: var(--chart-pipe-bg);
}

.chart-chip__rule {
  position: absolute;
  top: 0.4rem;
  bottom: 0.4rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-pipe-ink);
}

.chart-chip--selected {
  box-shadow: 0 0 0 2px var(--app-accent);
}

.chart-chip--dragging {
  opacity: 0.45;
  transform: scale(0.96);
}

.chart-chip--drop-before,
.chart-chip--drop-after {
  position: relative;
  z-index: 1;
}

.chart-chip--drop-before::before,
.chart-chip--drop-after::after {
  content: '';
  position: absolute;
  top: 0.15rem;
  bottom: 0.15rem;
  width: 3px;
  border-radius: var(--app-radius-full);
  background: var(--app-accent);
  pointer-events: none;
}

.chart-chip--drop-before::before {
  left: -0.2rem;
}

.chart-chip--drop-after::after {
  right: -0.2rem;
}

.chart-chip--drop-swap {
  z-index: 1;
  box-shadow: 0 0 0 2px var(--app-accent);
  background: color-mix(in srgb, var(--app-accent) 14%, transparent);
}

.chart-chip small {
  font-size: 0.65em;
  opacity: 0.55;
  font-weight: 700;
}

.chart-bar-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  gap: 0.35rem;
  min-height: 2rem;
  margin-left: 0;
  padding: 0 0.85rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 750;
  cursor: pointer;
}

.chart-bar-add :deep(.app-icon) {
  flex-shrink: 0;
}

.chart-bar-add--first {
  display: flex;
  width: 100%;
  margin-left: 0;
  min-height: 2rem;
  padding: 0 0.75rem;
  border-radius: var(--app-radius);
  font-size: var(--app-text-xs);
}

.chart-section__drop--on {
  background: color-mix(in srgb, var(--app-accent) 18%, var(--app-hover));
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-accent) 40%, transparent);
}

.chart-section__drop {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2rem;
  padding: 0 0.75rem;
  border-radius: var(--app-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  font-size: var(--app-text-xs);
  font-weight: 750;
}

.chart-editor__add-sections-fade {
  min-width: 0;
}

.chart-editor__add-sections-fade :deep(.chart-editor__add-sections) {
  gap: 0.4rem;
  overscroll-behavior-x: contain;
}

.chart-editor__add-pill {
  flex-shrink: 0;
  min-height: 2rem;
  padding: 0 0.7rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-muted);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 700;
  cursor: pointer;
}

</style>
