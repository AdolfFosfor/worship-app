<script setup lang="ts">
import type {
  AnnotationPreset,
  ChordChart,
  SectionType,
  SongLyricsDoc,
  TimeSignature,
} from '~~/shared/types'
import { SECTION_TYPES } from '~~/shared/types'
import {
  ChartHistory,
  SECTION_ACCENT_VAR,
  SECTION_COLOR_VAR,
  chartFromProgressionAndLyrics,
  createAnnotation,
  createChord,
  createEmptyChart,
  getMeter,
  isPlainProgression,
  isValidTimeSignature,
  parseLegacyChords,
  sectionAutoTitle,
} from '~/utils/music/chart'
import {
  addBar,
  addSection,
  // clearBar,
  // mergeBars,
  moveBar,
  moveItem,
  moveSection,
  duplicateBar,
  duplicateItem,
  duplicateSection,
  swapItems,
  removeBar,
  removeItem,
  replaceItem,
  removeSection,
  pruneEmptyBars,
  updateSection,
  withChart,
  insertItem,
} from '~/utils/music/chart/ops'
import { icons } from '~/utils/icons'
import { useEditorReveal } from '~/composables/useEditorReveal'

const { t } = useAppLocale()
const haptics = useHaptics()
const { requireDanger } = useAppConfirm()

function sectionLabel(type: string) {
  return t(`chart.section.${type}`)
}

function autoSectionTitle(sectionId: string) {
  return sectionAutoTitle(chart.value.sections, sectionId, sectionLabel)
}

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
  }>(),
  {
    legacyChords: null,
    lyricsDoc: null,
    title: null,
    timeSignature: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: ChordChart]
  'update:legacyChords': [value: string | null]
}>()

const { revealElement, revealSelector } = useEditorReveal()
const {
  trackEl: addSectionsTrackEl,
  fadeLeft: addSectionsFadeLeft,
  fadeRight: addSectionsFadeRight,
  updateEdges: updateAddSectionsEdges,
} = useScrollEdgeFade()

const history = new ChartHistory()
const canUndo = ref(false)
const canRedo = ref(false)
const keyboardOpen = ref(false)
const typeMenu = ref<{ sectionId: string; top: number; left: number } | null>(null)

/** UI-facing section types — no freeform «Секция». */
const pickableSectionTypes = SECTION_TYPES.filter((type) => type !== 'custom') as SectionType[]
const sectionTypeOptions = computed(() =>
  pickableSectionTypes.map((value) => ({
    label: t(`chart.section.${value}`),
    value,
  })),
)

type Selection = {
  sectionId: string
  barId: string
  /** Index where the next chord/annotation will be inserted. */
  insertIndex: number
  itemId?: string
}

const selected = ref<Selection | null>(null)

function initialChartMeter(): TimeSignature {
  const value = props.timeSignature
  return value && isValidTimeSignature(value) ? value : '4/4'
}

/** Stable draft while parent has not yet committed chordChart (avoids new IDs every render). */
const draftChart = ref<ChordChart>(props.modelValue ?? createEmptyChart(initialChartMeter()))

const chart = computed(() => props.modelValue ?? draftChart.value)
const hasLegacy = computed(() => Boolean(props.legacyChords?.trim()))
const showConvert = computed(() => hasLegacy.value && !props.modelValue)
/** Hidden while chart already exists; convertLegacy kept for a later UX pass. */
const showReconvert = computed(() => false)

const typeMenuCurrentType = computed(() => {
  const id = typeMenu.value?.sectionId
  if (!id) return null
  return chart.value.sections.find((s) => s.id === id)?.type ?? null
})

type DragKind = 'item' | 'bar' | 'section'
const drag = ref<{
  kind: DragKind
  sectionId: string
  barId?: string
  itemId?: string
  /** Alt/Option — дублировать чип при дропе */
  duplicate?: boolean
} | null>(null)
const dropHint = ref<{
  sectionId: string
  barId?: string
  index: number
  /** Край чипа-цели: линия до/после */
  edge?: 'before' | 'after'
  overItemId?: string
  mode?: 'insert' | 'swap'
} | null>(null)
const longPressTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const sectionDragArmed = ref<{
  sectionId: string
  x: number
  y: number
} | null>(null)
const sectionDragSuppressClick = ref(false)
const barGripSuppressClick = ref(false)
const itemChipSuppressClick = ref(false)
/** Grip: ждать сдвиг, иначе это клик → выбор такта */
const barDragArmed = ref<{
  sectionId: string
  barId: string
  x: number
  y: number
  itemCount: number
} | null>(null)
/** Чип: ждать сдвиг / long-press, иначе клик → выбор аккорда */
const itemDragArmed = ref<{
  sectionId: string
  barId: string
  itemId: string
  afterIndex: number
  x: number
  y: number
} | null>(null)
/** Точка pointerdown — не коммитить swap/move при почти-клике */
const itemDragOrigin = ref<{ x: number; y: number } | null>(null)

/** ⌥-copy для тактов и чипов */
const isCopyDragActive = computed(
  () => drag.value?.kind === 'item' || drag.value?.kind === 'bar',
)
const {
  wantsCopy: dragWantsCopy,
  isDuplicating: isDragDuplicating,
  armFromPointerEvent: armDragCopyFromPointer,
  reset: resetDragCopyModifier,
} = useCopyDragModifier(isCopyDragActive)

watch(dragWantsCopy, (on) => {
  if (!on || !drag.value || drag.value.duplicate) return
  if (drag.value.kind !== 'item' && drag.value.kind !== 'bar') return
  drag.value = { ...drag.value, duplicate: true }
})

function syncHistoryFlags() {
  canUndo.value = history.canUndo
  canRedo.value = history.canRedo
}

function currentChart(): ChordChart {
  return props.modelValue ?? draftChart.value
}

function commit(next: ChordChart) {
  history.push(currentChart())
  draftChart.value = next
  emit('update:modelValue', next)
  syncHistoryFlags()
}

function undo() {
  const prev = history.undo(currentChart())
  if (!prev) return
  draftChart.value = prev
  emit('update:modelValue', prev)
  syncHistoryFlags()
}

function redo() {
  const next = history.redo(currentChart())
  if (!next) return
  draftChart.value = next
  emit('update:modelValue', next)
  syncHistoryFlags()
}

const barMenuId = ref<string | null>(null)

function ensureChart(): ChordChart {
  if (props.modelValue) {
    draftChart.value = props.modelValue
    return props.modelValue
  }
  emit('update:modelValue', draftChart.value)
  return draftChart.value
}

function openKeyboard() {
  ensureChart()
  barMenuId.value = null
  keyboardOpen.value = true
}

function closeChrome() {
  keyboardOpen.value = false
}

/** Клик вне схемы / пилюль секций / самой KB — закрыть клавиатуру (без свайпа). */
function onKeyboardOutsidePointerDown(event: PointerEvent) {
  if (!keyboardOpen.value) return
  const target = event.target
  if (!(target instanceof Element)) return
  if (
    target.closest(
      [
        '.chord-kb',
        '.chart-note-sheet',
        '.chart-editor__score',
        '.chart-editor__add-sections',
        '.chart-type-menu',
      ].join(','),
    )
  ) {
    return
  }
  closeChrome()
}

function revealSelection(opts?: { force?: boolean }) {
  const sel = selected.value
  if (!sel) return
  void nextTick(() => {
    if (sel.itemId) {
      revealSelector(`[data-item-id="${sel.itemId}"]`, opts)
      return
    }
    const insert = document.querySelector(
      `[data-insert-slot][data-bar-id="${sel.barId}"][data-index="${sel.insertIndex}"]`,
    )
    if (insert) {
      revealElement(insert, opts)
      return
    }
    revealSelector(`[data-bar-id="${sel.barId}"].chart-bar`, opts)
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
  const section = live.sections.find((s) => s.id === sel.sectionId)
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
  const ts = isValidTimeSignature(props.timeSignature) ? props.timeSignature : '4/4'
  const parsed =
    isPlainProgression(props.legacyChords) && props.lyricsDoc?.blocks.length
      ? chartFromProgressionAndLyrics(props.legacyChords, props.lyricsDoc, ts)
      : parseLegacyChords(props.legacyChords)
  if (isValidTimeSignature(ts)) parsed.timeSignature = ts
  history.clear()
  draftChart.value = parsed
  emit('update:modelValue', parsed)
  syncHistoryFlags()
  const first = parsed.sections[0]
  const bar = first?.bars[0]
  if (first && bar) {
    selected.value = { sectionId: first.id, barId: bar.id, insertIndex: bar.items.length }
  }
}

function setTimeSignature(ts: TimeSignature) {
  const live = currentChart()
  if (live.timeSignature === ts) return
  const { barPulses } = getMeter(ts)
  commit(
    withChart(currentChart(), (d) => {
      d.timeSignature = ts
      // Keep sequence intact; only clamp explicit durations that no longer fit the pulse grid.
      for (const section of d.sections) {
        for (const bar of section.bars) {
          for (const item of bar.items) {
            if (item.kind === 'chord' && item.duration && item.duration.beats > barPulses) {
              item.duration = { ...item.duration, beats: barPulses }
            }
          }
        }
      }
    }),
  )
}

watch(
  () => props.timeSignature,
  (value) => {
    if (!value || !isValidTimeSignature(value)) return
    setTimeSignature(value)
  },
)

function sectionIsEmpty(sectionId: string) {
  const section = chart.value.sections.find((s) => s.id === sectionId)
  if (!section) return true
  return section.bars.every((b) => b.items.length === 0)
}

/** Hide empty CTA once user started inserting into this section. */
function sectionShowsEmptyCta(sectionId: string) {
  if (selected.value?.sectionId === sectionId) return false
  return sectionIsEmpty(sectionId)
}

function startFirstBar(sectionId: string) {
  const live = ensureChart()
  const section = live.sections.find((s) => s.id === sectionId) ?? live.sections[0]
  if (!section) return
  let bar = section.bars[0]
  if (!bar) {
    const next = addBar(live, section.id)
    commit(next)
    bar = next.sections.find((s) => s.id === section.id)?.bars[0]
  }
  if (!bar) return
  selected.value = { sectionId: section.id, barId: bar.id, insertIndex: 0 }
  openKeyboard()
}

function onAddSection(type: SectionType) {
  const next = addSection(currentChart(), type)
  commit(next)
  const section = next.sections[next.sections.length - 1]
  const bar = section?.bars[0]
  if (!section || !bar) return
  selected.value = { sectionId: section.id, barId: bar.id, insertIndex: 0 }
  openKeyboard()
  void nextTick(() => revealSelection({ force: true }))
}

/** Уходя с секции — выкидываем оставшиеся пустые такты. */
function pruneEmptyBarsFromSection(sectionId: string) {
  if (drag.value) return
  const base = currentChart()
  const section = base.sections.find((s) => s.id === sectionId)
  if (!section?.bars.some((b) => b.items.length === 0)) return
  commit(pruneEmptyBars(base, sectionId))
}

watch(
  () => selected.value?.sectionId ?? null,
  (nextId, prevId) => {
    if (prevId && prevId !== nextId) pruneEmptyBarsFromSection(prevId)
  },
)

function onRemoveSection(sectionId: string) {
  commit(removeSection(currentChart(), sectionId))
  if (selected.value?.sectionId === sectionId) selected.value = null
}

function confirmRemoveSection(sectionId: string) {
  const title = autoSectionTitle(sectionId)
  requireDanger({
    title: t('chart.deleteSectionConfirmTitle'),
    message: t('chart.deleteSectionConfirmMessage', { title }),
    acceptLabel: t('common.delete'),
    accept: () => onRemoveSection(sectionId),
  })
}

function onDuplicateSection(sectionId: string) {
  commit(duplicateSection(currentChart(), sectionId))
  haptics.impact('medium')
}

const sectionSwipeActions = computed(() => [
  {
    id: 'duplicate',
    label: t('common.duplicate'),
    icon: icons.copy,
    tone: 'accent' as const,
  },
  {
    id: 'delete',
    label: t('common.delete'),
    icon: icons.trash,
    tone: 'danger' as const,
  },
])

function onSectionSwipeAction(sectionId: string, actionId: string) {
  if (actionId === 'duplicate') onDuplicateSection(sectionId)
  else if (actionId === 'delete') confirmRemoveSection(sectionId)
}

function changeSectionType(sectionId: string, type: SectionType) {
  commit(updateSection(currentChart(), sectionId, { type }))
}

function closeTypeMenu() {
  typeMenu.value = null
}

function toggleTypeMenu(event: MouseEvent, sectionId: string) {
  event.preventDefault()
  event.stopPropagation()
  if (typeMenu.value?.sectionId === sectionId) {
    closeTypeMenu()
    return
  }
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  const menuWidth = 168
  const left = Math.min(
    Math.max(8, rect.left),
    Math.max(8, window.innerWidth - menuWidth - 8),
  )
  typeMenu.value = {
    sectionId,
    top: rect.bottom + 6,
    left,
  }
}

function onSectionBadgeClick(event: MouseEvent, sectionId: string) {
  if (sectionDragSuppressClick.value) {
    sectionDragSuppressClick.value = false
    event.preventDefault()
    event.stopPropagation()
    return
  }
  toggleTypeMenu(event, sectionId)
}

function pickSectionType(type: SectionType) {
  const sectionId = typeMenu.value?.sectionId
  if (sectionId) changeSectionType(sectionId, type)
  closeTypeMenu()
}

function onTypeMenuPointerDown(event: PointerEvent) {
  const target = event.target as Node | null
  if (!target) return
  if ((target as Element).closest?.('.chart-type-menu, .chart-section__badge')) return
  closeTypeMenu()
}

function selectInsert(sectionId: string, barId: string, insertIndex: number) {
  ensureChart()
  selected.value = { sectionId, barId, insertIndex }
  openKeyboard()
  revealSelection({ force: true })
}

function selectBar(sectionId: string, barId: string, itemCount: number) {
  selected.value = { sectionId, barId, insertIndex: itemCount }
  openKeyboard()
  revealSelection({ force: true })
}

/** Move insert caret like iOS spacebar trackpad (±1 slot, across bars at edges). */
function moveCaret(delta: number) {
  const sel = selected.value
  if (!sel || !delta) return
  const section = currentChart().sections.find((s) => s.id === sel.sectionId)
  if (!section) return
  const barIdx = section.bars.findIndex((b) => b.id === sel.barId)
  if (barIdx < 0) return
  const bar = section.bars[barIdx]!
  let index = sel.insertIndex + delta
  let nextBarIdx = barIdx
  let nextBar = bar

  while (index < 0 && nextBarIdx > 0) {
    nextBarIdx -= 1
    nextBar = section.bars[nextBarIdx]!
    index = nextBar.items.length + index + 1
  }
  while (index > nextBar.items.length && nextBarIdx < section.bars.length - 1) {
    index -= nextBar.items.length + 1
    nextBarIdx += 1
    nextBar = section.bars[nextBarIdx]!
  }
  index = Math.max(0, Math.min(nextBar.items.length, index))
  selected.value = {
    sectionId: sel.sectionId,
    barId: nextBar.id,
    insertIndex: index,
  }
  revealSelection({ force: true })
}

function onBarGripClick(sectionId: string, barId: string, itemCount: number) {
  if (barGripSuppressClick.value) {
    barGripSuppressClick.value = false
    return
  }
  selectBar(sectionId, barId, itemCount)
}

function selectItem(sectionId: string, barId: string, itemId: string, afterIndex: number) {
  barMenuId.value = null
  selected.value = { sectionId, barId, insertIndex: afterIndex + 1, itemId }
  openKeyboard()
  revealSelection({ force: true })
}

function onItemChipClick(sectionId: string, barId: string, itemId: string, afterIndex: number) {
  if (itemChipSuppressClick.value) {
    itemChipSuppressClick.value = false
    return
  }
  selectItem(sectionId, barId, itemId, afterIndex)
}

function onRemoveBar(sectionId: string, barId: string) {
  commit(removeBar(currentChart(), sectionId, barId))
  if (selected.value?.barId === barId) selected.value = null
}

// Меню такта временно отключено
// function onClearBar(sectionId: string, barId: string) {
//   commit(clearBar(currentChart(), sectionId, barId))
//   if (selected.value?.barId === barId) {
//     selected.value = { sectionId, barId, insertIndex: 0 }
//   }
// }
//
// function onMergeWithNext(sectionId: string, barId: string) {
//   const section = currentChart().sections.find((s) => s.id === sectionId)
//   if (!section) return
//   const idx = section.bars.findIndex((b) => b.id === barId)
//   const next = section.bars[idx + 1]
//   if (!next) return
//   commit(mergeBars(currentChart(), sectionId, barId, next.id))
// }

function resolveInsertTarget(base: ChordChart) {
  const target = selected.value
  const section =
    (target && base.sections.find((s) => s.id === target.sectionId)) || base.sections[0]
  if (!section) return null
  const bar =
    (target && section.bars.find((b) => b.id === target.barId)) || section.bars[0]
  if (!bar) return null
  const insertIndex = target?.insertIndex ?? bar.items.length
  return { sectionId: section.id, barId: bar.id, insertIndex }
}

function onChord(symbol: string) {
  const base = currentChart()
  const sel = selected.value
  const chord = createChord(symbol)
  if (sel?.itemId) {
    commit(replaceItem(base, sel.sectionId, sel.barId, sel.itemId, chord))
    selected.value = {
      sectionId: sel.sectionId,
      barId: sel.barId,
      insertIndex: sel.insertIndex,
      itemId: chord.id,
    }
    void nextTick(() => revealSelection({ force: true }))
    return
  }
  const target = resolveInsertTarget(base)
  if (!target) return
  commit(insertItem(base, target.sectionId, target.barId, chord, target.insertIndex))
  selected.value = {
    sectionId: target.sectionId,
    barId: target.barId,
    insertIndex: target.insertIndex + 1,
  }
  void nextTick(() => revealSelection({ force: true }))
}

function onAnnotation(text: string, preset?: AnnotationPreset) {
  const base = currentChart()
  const sel = selected.value
  const note = createAnnotation(text, preset)
  if (sel?.itemId) {
    commit(replaceItem(base, sel.sectionId, sel.barId, sel.itemId, note))
    selected.value = {
      sectionId: sel.sectionId,
      barId: sel.barId,
      insertIndex: sel.insertIndex,
      itemId: note.id,
    }
    void nextTick(() => revealSelection({ force: true }))
    return
  }
  const target = resolveInsertTarget(base)
  if (!target) return
  commit(insertItem(base, target.sectionId, target.barId, note, target.insertIndex))
  selected.value = {
    sectionId: target.sectionId,
    barId: target.barId,
    insertIndex: target.insertIndex + 1,
  }
  void nextTick(() => revealSelection({ force: true }))
}

function onNextBar() {
  const base = currentChart()
  const sectionId = selected.value?.sectionId ?? base.sections[0]?.id
  if (!sectionId) return
  const section = base.sections.find((s) => s.id === sectionId)
  if (!section) return
  const afterId = selected.value?.barId ?? section.bars[section.bars.length - 1]?.id
  const next = addBar(base, sectionId, afterId)
  commit(next)
  const updated = next.sections.find((s) => s.id === sectionId)
  const afterIdx = afterId ? (updated?.bars.findIndex((x) => x.id === afterId) ?? -1) : -1
  const newBar = updated?.bars[afterIdx + 1] ?? updated?.bars[updated.bars.length - 1]
  if (newBar) selected.value = { sectionId, barId: newBar.id, insertIndex: 0 }
  void nextTick(() => revealSelection({ force: true }))
}

function onRemoveItem(sectionId: string, barId: string, itemId: string) {
  const bar = currentChart().sections.find((s) => s.id === sectionId)?.bars.find((b) => b.id === barId)
  const idx = bar?.items.findIndex((i) => i.id === itemId) ?? -1
  commit(removeItem(currentChart(), sectionId, barId, itemId))
  selected.value = {
    sectionId,
    barId,
    insertIndex: Math.max(0, idx),
  }
}

function onKeyboardDelete() {
  const sel = selected.value
  if (!sel) return
  if (sel.itemId) {
    onRemoveItem(sel.sectionId, sel.barId, sel.itemId)
  } else {
    onRemoveBar(sel.sectionId, sel.barId)
  }
  haptics.warning()
}

function clearLongPress() {
  if (longPressTimer.value) {
    clearTimeout(longPressTimer.value)
    longPressTimer.value = null
  }
}

function updateItemDropHintAt(clientX: number, clientY: number) {
  if (drag.value?.kind !== 'item' || !drag.value.itemId) return
  const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null
  if (!target) return
  const sectionDrop = target.closest('[data-drop-section]') as HTMLElement | null
  if (sectionDrop?.dataset.sectionId) {
    dropHint.value = {
      sectionId: sectionDrop.dataset.sectionId,
      barId: sectionDrop.dataset.barId || undefined,
      index: 0,
      mode: 'insert',
    }
    return
  }
  const bar = target.closest('[data-drop-bar]') as HTMLElement | null
  if (!bar) return
  dropHint.value = itemDropHintFromBar(bar, clientX, drag.value.itemId)
}

function beginItemDrag(
  sectionId: string,
  barId: string,
  itemId: string,
  originX: number,
  originY: number,
) {
  if (drag.value?.kind === 'item' && drag.value.itemId === itemId) return
  itemDragArmed.value = null
  itemDragOrigin.value = { x: originX, y: originY }
  drag.value = {
    kind: 'item',
    sectionId,
    barId,
    itemId,
    duplicate: dragWantsCopy.value,
  }
  haptics.grab()
}

function startItemDrag(
  sectionId: string,
  barId: string,
  itemId: string,
  afterIndex: number,
  e: PointerEvent,
) {
  if (e.button != null && e.button !== 0) return
  // Не preventDefault — иначе клик выбора не приходит (как у grip такта)
  clearLongPress()
  // Без setPointerCapture: ⌥+drag на macOS отменяет capture и рвёт pointer-поток
  resetDragCopyModifier()
  armDragCopyFromPointer(e)
  itemChipSuppressClick.value = false
  itemDragArmed.value = {
    sectionId,
    barId,
    itemId,
    afterIndex,
    x: e.clientX,
    y: e.clientY,
  }

  // Touch: long-press → drag; мышь — только после сдвига ≥8px
  if (e.pointerType === 'touch') {
    longPressTimer.value = setTimeout(() => {
      beginItemDrag(sectionId, barId, itemId, e.clientX, e.clientY)
    }, 320)
  }
}

function maybeStartArmedItemDrag(clientX: number, clientY: number) {
  const armed = itemDragArmed.value
  if (!armed || drag.value) return false
  if (Math.hypot(clientX - armed.x, clientY - armed.y) < 8) return false
  beginItemDrag(armed.sectionId, armed.barId, armed.itemId, armed.x, armed.y)
  return true
}

/** Короткий тап по чипу без сдвига → выбрать аккорд */
function finishArmedItemTap() {
  const armed = itemDragArmed.value
  clearLongPress()
  itemDragArmed.value = null
  itemDragOrigin.value = null
  resetDragCopyModifier()
  if (!armed) return
  selectItem(armed.sectionId, armed.barId, armed.itemId, armed.afterIndex)
  itemChipSuppressClick.value = true
}

function beginSectionDrag(sectionId: string) {
  if (drag.value) return
  clearLongPress()
  closeTypeMenu()
  sectionDragSuppressClick.value = true
  barMenuId.value = null
  drag.value = { kind: 'section', sectionId }
  haptics.grab()
}

function startSectionDrag(sectionId: string, e: PointerEvent) {
  if (e.button != null && e.button !== 0) return
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture?.(e.pointerId)
  clearLongPress()
  sectionDragSuppressClick.value = false
  sectionDragArmed.value = { sectionId, x: e.clientX, y: e.clientY }
  longPressTimer.value = setTimeout(() => {
    beginSectionDrag(sectionId)
  }, 320)
}

function beginBarDrag(sectionId: string, barId: string) {
  if (drag.value?.kind === 'bar' && drag.value.barId === barId) return
  barMenuId.value = null
  barDragArmed.value = null
  drag.value = {
    kind: 'bar',
    sectionId,
    barId,
    duplicate: dragWantsCopy.value,
  }
  haptics.grab()
}

function startBarDrag(
  sectionId: string,
  barId: string,
  e: PointerEvent,
  itemCount = 0,
) {
  // Не preventDefault на pointerdown — иначе клик выбора не приходит
  clearLongPress()
  resetDragCopyModifier()
  armDragCopyFromPointer(e)
  barGripSuppressClick.value = false
  barDragArmed.value = {
    sectionId,
    barId,
    x: e.clientX,
    y: e.clientY,
    itemCount,
  }

  // Touch: long-press сразу в drag; мышь — только после сдвига ≥8px
  if (e.pointerType === 'touch') {
    longPressTimer.value = setTimeout(() => {
      beginBarDrag(sectionId, barId)
    }, 320)
  }
}

function updateBarDropHintAt(clientX: number, clientY: number) {
  if (drag.value?.kind !== 'bar' || !drag.value.barId) return
  const target = document.elementFromPoint(clientX, clientY) as HTMLElement | null
  if (!target) return

  // Явные слоты: начало секции / «+ такт» в конце
  const sectionDrop = target.closest(
    '[data-drop-section], [data-drop-section-end]',
  ) as HTMLElement | null
  if (sectionDrop?.dataset.sectionId) {
    dropHint.value = {
      sectionId: sectionDrop.dataset.sectionId,
      index: Number(sectionDrop.dataset.barIndex ?? 0),
      mode: 'insert',
      edge: Number(sectionDrop.dataset.barIndex ?? 0) === 0 ? 'before' : 'after',
    }
    return
  }

  const bar = target.closest('[data-drop-bar]') as HTMLElement | null
  if (bar && bar.dataset.barId !== drag.value.barId) {
    dropHint.value = barDropHintFromBar(bar, clientX)
    return
  }

  // Весь блок секции: верх → в начало, низ → в конец
  const block = target.closest('[data-drop-section-block]') as HTMLElement | null
  if (!block?.dataset.sectionId) return
  const sectionId = block.dataset.sectionId
  const bars = [
    ...block.querySelectorAll<HTMLElement>(':scope [data-drop-bar]'),
  ]
  if (!bars.length) {
    dropHint.value = { sectionId, index: 0, edge: 'before', mode: 'insert' }
    return
  }
  const first = bars[0]!.getBoundingClientRect()
  const last = bars[bars.length - 1]!.getBoundingClientRect()
  if (clientY < first.top + Math.min(28, first.height * 0.45)) {
    dropHint.value = { sectionId, index: 0, edge: 'before', mode: 'insert' }
    return
  }
  if (clientY > last.bottom - Math.min(28, last.height * 0.45)) {
    dropHint.value = {
      sectionId,
      index: bars.length,
      edge: 'after',
      mode: 'insert',
    }
    return
  }
  // Ближайший такт по Y
  let best: HTMLElement | null = null
  let bestDist = Infinity
  for (const b of bars) {
    if (b.dataset.barId === drag.value.barId) continue
    const r = b.getBoundingClientRect()
    const cy = (r.top + r.bottom) / 2
    const d = Math.abs(clientY - cy)
    if (d < bestDist) {
      bestDist = d
      best = b
    }
  }
  if (best) dropHint.value = barDropHintFromBar(best, clientX)
}

/** Индекс вставки секции по Y: верх первой → 0, низ последней → length. */
function sectionDropHintFromY(clientY: number): {
  sectionId: string
  index: number
  edge: 'before' | 'after'
  mode: 'insert'
} | null {
  const blocks = [
    ...document.querySelectorAll<HTMLElement>('[data-drop-section-block]'),
  ]
  if (!blocks.length) return null

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!
    const rect = block.getBoundingClientRect()
    const mid = rect.top + rect.height / 2
    if (clientY < mid) {
      return {
        sectionId: block.dataset.sectionId!,
        index: i,
        edge: 'before',
        mode: 'insert',
      }
    }
  }

  const last = blocks[blocks.length - 1]!
  return {
    sectionId: last.dataset.sectionId!,
    index: blocks.length,
    edge: 'after',
    mode: 'insert',
  }
}

function barDropHintFromBar(
  bar: HTMLElement,
  clientX: number,
): {
  sectionId: string
  barId: string
  index: number
  edge: 'before' | 'after'
  mode: 'insert'
} {
  const sectionId = bar.dataset.sectionId!
  const barId = bar.dataset.barId!
  const barIndex = Number(bar.dataset.barIndex ?? 0)
  const rect = bar.getBoundingClientRect()
  const edge: 'before' | 'after' = clientX < rect.left + rect.width / 2 ? 'before' : 'after'
  return {
    sectionId,
    barId,
    index: edge === 'before' ? barIndex : barIndex + 1,
    edge,
    mode: 'insert',
  }
}

watch(
  () =>
    dropHint.value
      ? `${dropHint.value.sectionId}:${dropHint.value.barId ?? ''}:${dropHint.value.index}:${dropHint.value.edge ?? ''}:${dropHint.value.mode ?? ''}`
      : null,
  (next, prev) => {
    if (!drag.value || !next || next === prev) return
    haptics.tick()
  },
)

function itemDropHintFromBar(
  bar: HTMLElement,
  clientX: number,
  dragItemId: string,
): {
  sectionId: string
  barId: string
  index: number
  edge?: 'before' | 'after'
  overItemId?: string
  mode?: 'insert' | 'swap'
} {
  const sectionId = bar.dataset.sectionId!
  const barId = bar.dataset.barId!
  const chips = [...bar.querySelectorAll<HTMLElement>('[data-drop-item]')].filter(
    (c) => c.dataset.itemId && c.dataset.itemId !== dragItemId,
  )
  if (!chips.length) {
    return { sectionId, barId, index: 0, mode: 'insert' }
  }

  for (let i = 0; i < chips.length; i++) {
    const chip = chips[i]!
    const rect = chip.getBoundingClientRect()
    const next = chips[i + 1]
    const zoneRight = next
      ? (rect.right + next.getBoundingClientRect().left) / 2
      : rect.right + 48
    if (clientX > zoneRight) continue

    const itemIndex = Number(chip.dataset.itemIndex ?? 0)
    const overItemId = chip.dataset.itemId!

    if (clientX < rect.left) {
      return {
        sectionId,
        barId,
        index: itemIndex,
        edge: 'before',
        overItemId,
        mode: 'insert',
      }
    }
    if (clientX > rect.right) {
      return {
        sectionId,
        barId,
        index: itemIndex + 1,
        edge: 'after',
        overItemId,
        mode: 'insert',
      }
    }

    const rel = clientX - rect.left
    const w = rect.width
    if (rel < w * 0.2) {
      return {
        sectionId,
        barId,
        index: itemIndex,
        edge: 'before',
        overItemId,
        mode: 'insert',
      }
    }
    if (rel > w * 0.8) {
      return {
        sectionId,
        barId,
        index: itemIndex + 1,
        edge: 'after',
        overItemId,
        mode: 'insert',
      }
    }
    return {
      sectionId,
      barId,
      index: itemIndex,
      overItemId,
      mode: 'swap',
    }
  }

  const last = chips[chips.length - 1]!
  return {
    sectionId,
    barId,
    index: Number(last.dataset.itemIndex ?? 0) + 1,
    edge: 'after',
    overItemId: last.dataset.itemId,
    mode: 'insert',
  }
}

function maybeStartArmedBarDrag(clientX: number, clientY: number) {
  const armed = barDragArmed.value
  if (!armed || drag.value) return false
  if (Math.hypot(clientX - armed.x, clientY - armed.y) < 8) return false
  beginBarDrag(armed.sectionId, armed.barId)
  return true
}

function onPointerMove(e: PointerEvent) {
  if (sectionDragArmed.value && !drag.value) {
    const armed = sectionDragArmed.value
    if (Math.hypot(e.clientX - armed.x, e.clientY - armed.y) >= 8) {
      beginSectionDrag(armed.sectionId)
    }
  }
  if (itemDragArmed.value && !drag.value) {
    armDragCopyFromPointer(e)
    maybeStartArmedItemDrag(e.clientX, e.clientY)
  }
  if (barDragArmed.value && !drag.value) {
    armDragCopyFromPointer(e)
    maybeStartArmedBarDrag(e.clientX, e.clientY)
  }
  if (!drag.value) return

  if (drag.value.kind === 'section') {
    const hint = sectionDropHintFromY(e.clientY)
    if (hint) dropHint.value = hint
    return
  }

  if (drag.value.kind === 'item') {
    armDragCopyFromPointer(e)
    updateItemDropHintAt(e.clientX, e.clientY)
    return
  }

  if (drag.value.kind === 'bar') {
    armDragCopyFromPointer(e)
    updateBarDropHintAt(e.clientX, e.clientY)
    return
  }
}

/** Защита от двойного pointerup+mouseup */
let dragFinishLock = false

function onPointerCancel(e: Event) {
  if (itemDragArmed.value && !drag.value) {
    clearLongPress()
    itemDragArmed.value = null
    itemDragOrigin.value = null
    resetDragCopyModifier()
    return
  }
  // ⌥: cancel без цели — ждём mouseup; с целью — коммитим сразу
  if (
    (drag.value?.kind === 'item' || drag.value?.kind === 'bar') &&
    !dropHint.value
  ) {
    return
  }
  finishDrag(e)
}

function onMouseDragMove(e: MouseEvent) {
  if (itemDragArmed.value && !drag.value) {
    armDragCopyFromPointer({
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      pointerType: 'mouse',
    })
    maybeStartArmedItemDrag(e.clientX, e.clientY)
  }
  if (barDragArmed.value && !drag.value) {
    armDragCopyFromPointer({
      altKey: e.altKey,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      pointerType: 'mouse',
    })
    maybeStartArmedBarDrag(e.clientX, e.clientY)
  }
  if (drag.value?.kind !== 'item' && drag.value?.kind !== 'bar') return
  armDragCopyFromPointer({
    altKey: e.altKey,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    pointerType: 'mouse',
  })
  if (drag.value.duplicate !== true && dragWantsCopy.value) {
    drag.value = { ...drag.value, duplicate: true }
  }
  if (drag.value.kind === 'item') updateItemDropHintAt(e.clientX, e.clientY)
  else updateBarDropHintAt(e.clientX, e.clientY)
}

function onMouseDragUp(e: MouseEvent) {
  if (itemDragArmed.value && !drag.value) {
    finishArmedItemTap()
    return
  }
  if (barDragArmed.value && !drag.value) {
    finishArmedBarTap()
    return
  }
  if (drag.value?.kind !== 'item' && drag.value?.kind !== 'bar') return
  finishDrag(e)
}

function onPointerUp(e?: Event) {
  if (itemDragArmed.value && !drag.value) {
    // Мышь: selection через mouseup/click; touch — здесь
    if (e instanceof PointerEvent && e.pointerType === 'mouse') return
    finishArmedItemTap()
    return
  }
  if (barDragArmed.value && !drag.value) {
    // Мышь: selection через mouseup/click; touch — здесь
    if (e instanceof PointerEvent && e.pointerType === 'mouse') return
    finishArmedBarTap()
    return
  }
  finishDrag(e)
}

/** Короткий тап по grip без сдвига → выбрать такт */
function finishArmedBarTap() {
  const armed = barDragArmed.value
  clearLongPress()
  barDragArmed.value = null
  resetDragCopyModifier()
  if (!armed) return
  selectBar(armed.sectionId, armed.barId, armed.itemCount)
  barGripSuppressClick.value = true
}

function finishDrag(e?: Event) {
  if (!drag.value || dragFinishLock) return
  dragFinishLock = true

  clearLongPress()
  sectionDragArmed.value = null
  barDragArmed.value = null
  itemDragArmed.value = null

  // Финальная точка + модификаторы с события отпускания
  let itemDragDistance = Infinity
  if (
    (drag.value.kind === 'item' || drag.value.kind === 'bar') &&
    e &&
    'clientX' in e
  ) {
    const ev = e as PointerEvent | MouseEvent
    if (drag.value.kind === 'item' && itemDragOrigin.value) {
      itemDragDistance = Math.hypot(
        ev.clientX - itemDragOrigin.value.x,
        ev.clientY - itemDragOrigin.value.y,
      )
    }
    armDragCopyFromPointer({
      altKey: ev.altKey,
      ctrlKey: ev.ctrlKey,
      shiftKey: ev.shiftKey,
      pointerType: 'pointerType' in ev ? (ev.pointerType as string) : 'mouse',
    })
    if (dragWantsCopy.value) {
      drag.value = { ...drag.value, duplicate: true }
    }
    // Почти-клик после long-press: не пересчитывать drop → не swap
    if (drag.value.kind === 'item' && itemDragDistance < 8) {
      dropHint.value = null
    } else if (drag.value.kind === 'item') {
      updateItemDropHintAt(ev.clientX, ev.clientY)
    } else {
      updateBarDropHintAt(ev.clientX, ev.clientY)
    }
  }

  let moved = false
  if (dropHint.value) {
    if (drag.value.kind === 'item' && drag.value.itemId) {
      const fromPath = {
        sectionId: drag.value.sectionId,
        barId: drag.value.barId!,
        itemId: drag.value.itemId,
      }
      let toBarId = dropHint.value.barId
      let baseChart = currentChart()
      if (!toBarId) {
        const sec = baseChart.sections.find((s) => s.id === dropHint.value!.sectionId)
        toBarId = sec?.bars[0]?.id
        if (!toBarId && dropHint.value.sectionId) {
          baseChart = addBar(baseChart, dropHint.value.sectionId)
          toBarId = baseChart.sections
            .find((s) => s.id === dropHint.value!.sectionId)
            ?.bars[0]?.id
        }
      }
      if (!toBarId) {
        /* нет куда вставить */
      } else {
        const toTarget = {
          sectionId: dropHint.value.sectionId,
          barId: toBarId,
          index: dropHint.value.index,
        }
        const wantsDuplicate = Boolean(drag.value.duplicate) || dragWantsCopy.value

        if (wantsDuplicate) {
          const next = duplicateItem(baseChart, fromPath, toTarget)
          commit(next)
          const copy = next.sections
            .find((s) => s.id === toTarget.sectionId)
            ?.bars.find((b) => b.id === toTarget.barId)?.items[toTarget.index]
          selected.value = {
            sectionId: toTarget.sectionId,
            barId: toTarget.barId,
            insertIndex: toTarget.index + 1,
            itemId: copy?.id,
          }
          moved = true
        } else if (
          dropHint.value.mode === 'swap' &&
          dropHint.value.overItemId &&
          dropHint.value.overItemId !== drag.value.itemId
        ) {
          const toPath = {
            sectionId: dropHint.value.sectionId,
            barId: toBarId,
            itemId: dropHint.value.overItemId,
          }
          const next = swapItems(baseChart, fromPath, toPath)
          commit(next)
          const bar = next.sections
            .find((s) => s.id === toPath.sectionId)
            ?.bars.find((b) => b.id === toPath.barId)
          const newIdx = bar?.items.findIndex((i) => i.id === fromPath.itemId) ?? -1
          selected.value = {
            sectionId: toPath.sectionId,
            barId: toPath.barId,
            insertIndex: newIdx >= 0 ? newIdx + 1 : dropHint.value.index,
          }
          moved = true
        } else if (dropHint.value.mode !== 'swap') {
          const sameBar =
            drag.value.sectionId === dropHint.value.sectionId &&
            drag.value.barId === toBarId
          const fromBar = baseChart.sections
            .find((s) => s.id === drag.value!.sectionId)
            ?.bars.find((b) => b.id === drag.value!.barId)
          const fromIdx = fromBar?.items.findIndex((i) => i.id === drag.value!.itemId) ?? -1
          const unchanged =
            sameBar && (fromIdx === dropHint.value.index || fromIdx + 1 === dropHint.value.index)
          if (!unchanged) {
            commit(moveItem(baseChart, fromPath, toTarget))
            selected.value = {
              sectionId: toTarget.sectionId,
              barId: toTarget.barId,
              insertIndex: toTarget.index + 1,
            }
            moved = true
          }
        }
      }
    } else if (drag.value.kind === 'bar' && drag.value.barId) {
      const barId = drag.value.barId
      const fromIdx =
        currentChart()
          .sections.find((s) => s.id === drag.value!.sectionId)
          ?.bars.findIndex((b) => b.id === barId) ?? -1
      const toSectionId = dropHint.value.sectionId
      const toIndex = dropHint.value.index
      const wantsDuplicate = Boolean(drag.value.duplicate) || dragWantsCopy.value

      if (wantsDuplicate && fromIdx >= 0) {
        const next = duplicateBar(
          currentChart(),
          { sectionId: drag.value.sectionId, barId },
          { sectionId: toSectionId, index: toIndex },
        )
        commit(next)
        const sec = next.sections.find((s) => s.id === toSectionId)
        const placedBar = sec
          ? (sec.bars[Math.min(toIndex, Math.max(0, sec.bars.length - 1))] ??
            sec.bars[0])
          : undefined
        if (placedBar) {
          selected.value = {
            sectionId: toSectionId,
            barId: placedBar.id,
            insertIndex: placedBar.items.length,
          }
        }
        moved = true
      } else {
        const sameSection = drag.value.sectionId === toSectionId
        const unchanged =
          sameSection &&
          fromIdx >= 0 &&
          (fromIdx === toIndex || fromIdx + 1 === toIndex)
        if (!unchanged && fromIdx >= 0) {
          const next = moveBar(
            currentChart(),
            { sectionId: drag.value.sectionId, barId },
            { sectionId: toSectionId, index: toIndex },
          )
          commit(next)
          selected.value = {
            sectionId: toSectionId,
            barId,
            insertIndex:
              next.sections
                .find((s) => s.id === toSectionId)
                ?.bars.find((b) => b.id === barId)?.items.length ?? 0,
          }
          moved = true
        }
      }
    } else if (drag.value.kind === 'section') {
      const fromIdx = currentChart().sections.findIndex(
        (s) => s.id === drag.value!.sectionId,
      )
      const unchanged =
        fromIdx >= 0 &&
        (fromIdx === dropHint.value.index || fromIdx + 1 === dropHint.value.index)
      if (!unchanged && fromIdx >= 0) {
        commit(moveSection(currentChart(), drag.value.sectionId, dropHint.value.index))
        moved = true
      }
    }
  }
  const wasBarDrag = drag.value?.kind === 'bar'
  const wasItemDrag = drag.value?.kind === 'item'
  const itemPath =
    wasItemDrag && drag.value.itemId && drag.value.barId
      ? {
          sectionId: drag.value.sectionId,
          barId: drag.value.barId,
          itemId: drag.value.itemId,
        }
      : null
  if (moved) {
    if (wasBarDrag) barGripSuppressClick.value = true
    if (wasItemDrag) itemChipSuppressClick.value = true
    haptics.drop()
  } else if (wasBarDrag) {
    // Был drag (даже без move) — не дублировать select через click
    barGripSuppressClick.value = true
  } else if (wasItemDrag && itemPath) {
    // Long-press без сдвига / drop без изменений → выбрать чип
    const bar = currentChart()
      .sections.find((s) => s.id === itemPath.sectionId)
      ?.bars.find((b) => b.id === itemPath.barId)
    const idx = bar?.items.findIndex((i) => i.id === itemPath.itemId) ?? -1
    if (idx >= 0) selectItem(itemPath.sectionId, itemPath.barId, itemPath.itemId, idx)
    itemChipSuppressClick.value = true
  }
  drag.value = null
  dropHint.value = null
  itemDragOrigin.value = null
  resetDragCopyModifier()
  queueMicrotask(() => {
    dragFinishLock = false
  })
}

function onKeydown(e: KeyboardEvent) {
  const meta = e.metaKey || e.ctrlKey
  if (e.key === 'Escape' && typeMenu.value) {
    e.preventDefault()
    closeTypeMenu()
    return
  }
  if (meta && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    e.preventDefault()
    undo()
  } else if (meta && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
    e.preventDefault()
    redo()
  } else if ((e.key === 'Backspace' || e.key === 'Delete') && selected.value) {
    const el = e.target as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
    e.preventDefault()
    if (selected.value.itemId) {
      onRemoveItem(selected.value.sectionId, selected.value.barId, selected.value.itemId)
    } else {
      onRemoveBar(selected.value.sectionId, selected.value.barId)
    }
  }
}

function isInsertActive(sectionId: string, barId: string, index: number) {
  const sel = selected.value
  return (
    keyboardOpen.value &&
    Boolean(sel) &&
    !sel!.itemId &&
    sel!.sectionId === sectionId &&
    sel!.barId === barId &&
    sel!.insertIndex === index
  )
}

function isItemSelected(itemId: string) {
  return selected.value?.itemId === itemId
}

function isBarSelected(sectionId: string, barId: string) {
  return selected.value?.sectionId === sectionId && selected.value?.barId === barId
}

function isDropOnItem(itemId: string, edge: 'before' | 'after') {
  return (
    dropHint.value?.mode === 'insert' &&
    dropHint.value.overItemId === itemId &&
    dropHint.value.edge === edge
  )
}

function isDropSwap(itemId: string) {
  return dropHint.value?.mode === 'swap' && dropHint.value.overItemId === itemId
}

function isBarDropEdge(barId: string, edge: 'before' | 'after') {
  return (
    drag.value?.kind === 'bar' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.barId === barId &&
    dropHint.value.edge === edge
  )
}

function isSectionDrop(sectionId: string) {
  return (
    drag.value?.kind === 'bar' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.sectionId === sectionId &&
    !dropHint.value.barId
  )
}

function isBarInsertAt(sectionId: string, index: number) {
  return (
    drag.value?.kind === 'bar' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.sectionId === sectionId &&
    dropHint.value.index === index &&
    !dropHint.value.barId
  )
}

function isItemSectionDrop(sectionId: string) {
  return (
    drag.value?.kind === 'item' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.sectionId === sectionId
  )
}

function isSectionBlockDrop(sectionId: string, edge: 'before' | 'after') {
  return (
    drag.value?.kind === 'section' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.sectionId === sectionId &&
    dropHint.value.edge === edge
  )
}

watch(keyboardOpen, (open) => {
  if (!open) return
  void nextTick(() => {
    revealSelection({ force: true })
    updateAddSectionsEdges()
  })
})

watch(
  selected,
  () => {
    if (!keyboardOpen.value) return
    void nextTick(() => revealSelection({ force: true }))
  },
  { deep: true },
)

onMounted(() => {
  if (!props.modelValue && !props.legacyChords?.trim()) {
    ensureChart()
  } else if (props.modelValue) {
    draftChart.value = props.modelValue
  }
})

useEventListener(window, 'pointermove', onPointerMove, { passive: true })
useEventListener(window, 'pointerup', onPointerUp)
useEventListener(window, 'pointercancel', onPointerCancel)
// Fallback: если pointer-поток умер на ⌥ — mouse* всё ещё идут
useEventListener(window, 'mousemove', onMouseDragMove, { passive: true, capture: true })
useEventListener(window, 'mouseup', onMouseDragUp, { capture: true })
useEventListener(window, 'keydown', onKeydown)
useEventListener(document, 'pointerdown', onTypeMenuPointerDown, true)
useEventListener(document, 'pointerdown', onKeyboardOutsidePointerDown, true)

onBeforeUnmount(() => {
  clearLongPress()
  document.documentElement.style.setProperty('--chart-kb-inset', '0px')
})
</script>

<template>
  <div
    class="chart-editor"
    :class="{
      'chart-editor--kb-open': keyboardOpen,
      'chart-editor--dragging': Boolean(drag),
      'chart-editor--dragging-bar': drag?.kind === 'bar',
      'chart-editor--dragging-section': drag?.kind === 'section',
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

    <div
      class="app-h-scroll-fade chart-editor__add-sections-fade"
      :class="{
        'app-h-scroll-fade--left': addSectionsFadeLeft,
        'app-h-scroll-fade--right': addSectionsFadeRight,
      }"
    >
      <div
        ref="addSectionsTrackEl"
        class="app-h-scroll-fade__track chart-editor__add-sections"
        @scroll.passive="updateAddSectionsEdges"
      >
        <button
          v-for="type in pickableSectionTypes"
          :key="type"
          type="button"
          class="chart-editor__add-pill"
          @click="onAddSection(type)"
        >
          + {{ t(`chart.section.${type}`) }}
        </button>
      </div>
    </div>

    <div class="chart-editor__score">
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
        v-for="(section, sectionIndex) in chart.sections"
        :key="section.id"
        class="chart-section-swipe"
        :disabled="Boolean(drag)"
        :end-actions="sectionSwipeActions"
        @action="onSectionSwipeAction(section.id, $event)"
      >
        <section
          class="chart-section"
          :class="{
            'chart-section--dragging': drag?.kind === 'section' && drag.sectionId === section.id,
            'chart-section--drop-before': isSectionBlockDrop(section.id, 'before'),
            'chart-section--drop-after': isSectionBlockDrop(section.id, 'after'),
          }"
          data-drop-section-block
          :data-section-id="section.id"
          :data-section-index="sectionIndex"
          :style="{
            '--section-wash': SECTION_COLOR_VAR[section.type] ?? SECTION_COLOR_VAR.custom,
            '--section-accent': SECTION_ACCENT_VAR[section.type] ?? SECTION_ACCENT_VAR.custom,
          }"
        >
        <header class="chart-section__head">
          <button
            type="button"
            class="chart-section__badge"
            :aria-label="t('chart.moveSection')"
            aria-haspopup="menu"
            @pointerdown.stop="startSectionDrag(section.id, $event)"
            @click="onSectionBadgeClick($event, section.id)"
          >
            <span class="chart-section__dot" aria-hidden="true" />
            <span>{{ autoSectionTitle(section.id) }}</span>
          </button>
        </header>

        <div
          v-if="!section.bars.length || sectionShowsEmptyCta(section.id)"
          class="chart-section__empty"
        >
          <div
            v-if="drag?.kind === 'bar' || drag?.kind === 'item'"
            class="chart-section__drop"
            :class="{
              'chart-section__drop--on':
                isSectionDrop(section.id) || isItemSectionDrop(section.id),
            }"
            data-drop-section
            :data-section-id="section.id"
            :data-bar-id="section.bars[0]?.id"
            data-bar-index="0"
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
            v-if="drag?.kind === 'bar'"
            class="chart-bar-drop-start"
            :class="{ 'chart-bar-drop-start--on': isBarInsertAt(section.id, 0) }"
            data-drop-section
            :data-section-id="section.id"
            data-bar-index="0"
            :aria-hidden="true"
          />
          <div
            v-for="(bar, barIndex) in section.bars"
            :key="bar.id"
            class="chart-bar"
            :class="{
              'chart-bar--selected': isBarSelected(section.id, bar.id),
              'chart-bar--empty': !bar.items.length,
              'chart-bar--dragging': drag?.kind === 'bar' && drag.barId === bar.id,
              'chart-bar--drop-before': isBarDropEdge(bar.id, 'before'),
              'chart-bar--drop-after': isBarDropEdge(bar.id, 'after'),
            }"
            data-drop-bar
            :data-section-id="section.id"
            :data-bar-id="bar.id"
            :data-bar-index="barIndex"
            :data-item-count="bar.items.length"
            @click="selectBar(section.id, bar.id, bar.items.length)"
          >
            <button
              type="button"
              class="chart-bar__grip"
              :aria-label="t('chart.moveBar')"
              @pointerdown.stop="startBarDrag(section.id, bar.id, $event, bar.items.length)"
              @dragstart.prevent
              @click.stop="onBarGripClick(section.id, bar.id, bar.items.length)"
            >
              <AppIcon :name="icons.grip" size="0.9rem" />
            </button>

            <!--
              body + display:contents у items: полоски и чипы в одном wrap-потоке,
              закрывающая | не наезжает, а уходит за последний чип / на следующую строку.
            -->
            <div class="chart-bar__body">
              <span class="chart-bar__pipe chart-bar__pipe--start" aria-hidden="true" />

              <div class="chart-bar__items" :class="{ 'chart-bar__items--dragging': drag?.kind === 'item' }">
                <button
                  type="button"
                  class="chart-caret-slot"
                  :class="{ 'chart-caret-slot--on': isInsertActive(section.id, bar.id, 0) }"
                  data-insert-slot
                  :data-bar-id="bar.id"
                  data-index="0"
                  :aria-label="t('chart.addChord')"
                  @click.stop="selectInsert(section.id, bar.id, 0)"
                >
                  <span v-if="isInsertActive(section.id, bar.id, 0)" class="chart-caret" aria-hidden="true" />
                </button>

                <template v-for="(item, itemIndex) in bar.items" :key="item.id">
                  <button
                    type="button"
                    class="chart-chip"
                    :class="[
                      item.kind === 'annotation' ? 'chart-chip--note' : 'chart-chip--chord',
                      {
                        'chart-chip--pipe': item.kind === 'annotation' && item.text === '|',
                        'chart-chip--selected': isItemSelected(item.id),
                        'chart-chip--dragging':
                          drag?.kind === 'item' && drag.itemId === item.id,
                        'chart-chip--drop-before': isDropOnItem(item.id, 'before'),
                        'chart-chip--drop-after': isDropOnItem(item.id, 'after'),
                        'chart-chip--drop-swap': isDropSwap(item.id),
                      },
                    ]"
                    data-drop-item
                    :data-item-id="item.id"
                    :data-section-id="section.id"
                    :data-bar-id="bar.id"
                    :data-item-index="itemIndex"
                    @pointerdown.stop="startItemDrag(section.id, bar.id, item.id, itemIndex, $event)"
                    @dragstart.prevent
                    @click.stop="onItemChipClick(section.id, bar.id, item.id, itemIndex)"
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
                      'chart-caret-slot--on': isInsertActive(section.id, bar.id, itemIndex + 1),
                    }"
                    data-insert-slot
                    :data-bar-id="bar.id"
                    :data-index="itemIndex + 1"
                    :aria-label="t('chart.insertHere')"
                    @click.stop="selectInsert(section.id, bar.id, itemIndex + 1)"
                  >
                    <span
                      v-if="isInsertActive(section.id, bar.id, itemIndex + 1)"
                      class="chart-caret"
                      aria-hidden="true"
                    />
                  </button>
                </template>
              </div>

              <span class="chart-bar__pipe chart-bar__pipe--end" aria-hidden="true" />
            </div>
          </div>

          <div
            class="chart-section__drop-end"
            :class="{ 'chart-section__drop-end--on': isSectionDrop(section.id) }"
            data-drop-section-end
            :data-section-id="section.id"
            :data-bar-index="section.bars.length"
            aria-hidden="true"
          />
        </div>
        </section>
      </SwipeDeleteRow>
    </div>

    <div v-if="showConvert || showReconvert" class="chart-editor__banner">
      <p>{{ showConvert ? t('chart.convertAsk') : t('chart.reconvertAsk') }}</p>
      <button type="button" class="chart-editor__banner-btn" @click="convertLegacy">
        {{ showConvert ? t('chart.convert') : t('chart.reconvert') }}
      </button>
    </div>

    <ChordKeyboard
      :open="keyboardOpen"
      :can-delete="Boolean(selected)"
      @close="closeChrome"
      @chord="onChord"
      @annotation="onAnnotation"
      @next-bar="onNextBar"
      @delete="onKeyboardDelete"
      @caret-move="moveCaret"
    />

    <Teleport to="body">
      <div
        v-if="typeMenu"
        class="chart-type-menu"
        role="menu"
        :aria-label="t('chart.sectionTypeMenu')"
        :style="{ top: `${typeMenu.top}px`, left: `${typeMenu.left}px` }"
      >
        <button
          v-for="opt in sectionTypeOptions"
          :key="opt.value"
          type="button"
          class="chart-type-menu__item"
          :class="{ 'chart-type-menu__item--on': typeMenuCurrentType === opt.value }"
          :style="{
            '--type-accent': SECTION_ACCENT_VAR[opt.value] ?? SECTION_ACCENT_VAR.custom,
          }"
          role="menuitemradio"
          :aria-checked="typeMenuCurrentType === opt.value"
          @click="pickSectionType(opt.value)"
        >
          <span class="chart-type-menu__dot" aria-hidden="true" />
          <span>{{ opt.label }}</span>
        </button>
      </div>
    </Teleport>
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
  border-radius: var(--app-radius-lg);
  background: transparent;
}

.chart-section-swipe :deep(.swipe-delete__content) {
  background: transparent;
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
  transition: opacity var(--app-duration) var(--app-ease);
}

.chart-section--dragging {
  opacity: 0.45;
}

.chart-section--drop-before,
.chart-section--drop-after {
  z-index: 1;
}

.chart-section--drop-before::before,
.chart-section--drop-after::after {
  content: '';
  position: absolute;
  left: 0.35rem;
  right: 0.35rem;
  height: 3px;
  border-radius: var(--app-radius-full);
  background: var(--app-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-accent) 28%, transparent);
  pointer-events: none;
}

.chart-section--drop-before::before {
  top: -0.2rem;
}

.chart-section--drop-after::after {
  bottom: -0.2rem;
}

.chart-section__head {
  display: flex;
  align-items: center;
  min-height: 1.4rem;
}

.chart-section__badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  max-width: 100%;
  min-height: 1.4rem;
  padding: 0.12rem 0.55rem;
  border: 0;
  border-radius: var(--app-nest-inner);
  background: color-mix(in srgb, var(--section-accent) 16%, transparent);
  color: var(--app-ink);
  font: inherit;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: 1.2;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.chart-section__badge:hover {
  background: color-mix(in srgb, var(--section-accent) 24%, transparent);
}

.chart-editor--dragging-section .chart-section__badge {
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

.chart-bar-drop-start {
  flex: 1 0 100%;
  width: 100%;
  height: 4px;
  min-height: 4px;
  margin: 0;
  border-radius: var(--app-radius-full);
  background: transparent;
  transition:
    background-color var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.chart-bar-drop-start--on {
  background: var(--app-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-accent) 28%, transparent);
}

.chart-bar {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  flex-wrap: nowrap;
  align-items: flex-start;
  gap: 0.15rem;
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
  row-gap: 0.2rem;
  min-width: 0;
  max-width: 100%;
}

.chart-bar--selected {
  background: color-mix(in srgb, var(--app-accent) 10%, transparent);
}

.chart-bar--dragging {
  opacity: 0.4;
}

.chart-bar--drop-before,
.chart-bar--drop-after {
  position: relative;
  z-index: 1;
}

.chart-bar--drop-before::before,
.chart-bar--drop-after::after {
  content: '';
  position: absolute;
  top: 0.1rem;
  bottom: 0.1rem;
  width: 3px;
  border-radius: var(--app-radius-full);
  background: var(--app-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-accent) 28%, transparent);
  pointer-events: none;
}

.chart-bar--drop-before::before {
  left: -0.2rem;
}

.chart-bar--drop-after::after {
  right: -0.2rem;
}

.chart-bar__grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.55rem;
  height: 2.35rem;
  flex-shrink: 0;
  padding: 0;
  user-select: none;
  -webkit-user-drag: none;
  border: 0;
  background: transparent;
  color: var(--app-faint);
  cursor: grab;
  touch-action: none;
  opacity: 0;
  transition: opacity var(--app-duration) var(--app-ease);
}

.chart-bar--selected .chart-bar__grip,
.chart-bar:hover .chart-bar__grip,
.chart-editor--dragging-bar .chart-bar__grip {
  opacity: 1;
}

.chart-bar__pipe {
  flex-shrink: 0;
  align-self: center;
  width: 2px;
  height: 1.65rem;
  border-radius: 1px;
  background: color-mix(in srgb, var(--app-ink) 55%, transparent);
  user-select: none;
}

.chart-bar--selected .chart-bar__pipe {
  background: color-mix(in srgb, var(--app-accent) 75%, var(--app-ink));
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

.chart-section__drop-end {
  flex: 1 1 1.5rem;
  min-width: 1.5rem;
  min-height: 2.2rem;
  border-radius: var(--app-radius-sm);
  background: transparent;
}

.chart-section__drop-end--on {
  background: color-mix(in srgb, var(--app-accent) 18%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--app-accent) 40%, transparent);
}

.chart-bar__menu {
  position: absolute;
  left: 0;
  top: calc(100% + 0.25rem);
  z-index: 5;
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  min-width: 11rem;
  padding: 0.35rem;
  border-radius: var(--app-radius);
  background: var(--app-surface);
  box-shadow: var(--app-shadow-soft);
}

.chart-bar__menu button {
  min-height: 1.65rem;
  padding: 0 0.5rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-2xs);
  font-weight: 650;
  cursor: pointer;
}

.chart-bar__menu-danger {
  color: var(--app-destructive) !important;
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
}

.chart-chip__rule {
  position: absolute;
  top: 0.4rem;
  bottom: 0.4rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-annotation-ink);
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

.chart-bar-add--drop-on,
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
  --app-h-scroll-fade-solid: var(--app-bg);
  min-width: 0;
}

.chart-editor__add-sections {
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

<style>
.chart-type-menu {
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

.chart-type-menu__item {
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

.chart-type-menu__item:hover,
.chart-type-menu__item:active {
  background: var(--app-hover);
}

.chart-type-menu__item--on {
  background: color-mix(in srgb, var(--type-accent, var(--app-accent)) 14%, transparent);
}

.chart-type-menu__dot {
  width: 0.45rem;
  height: 0.45rem;
  flex-shrink: 0;
  border-radius: var(--app-radius-full);
  background: var(--type-accent, var(--app-accent));
}
</style>
