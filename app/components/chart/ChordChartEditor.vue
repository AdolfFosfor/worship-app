<script setup lang="ts">
import Sortable from 'sortablejs'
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
  normalizeChordChart,
  parseLegacyChords,
  sectionAutoTitle,
} from '~/utils/music/chart'
import {
  addBar,
  addSection,
  moveItem,
  duplicateItem,
  duplicateSection,
  swapItems,
  removeItem,
  replaceItem,
  removeSection,
  reorderSections,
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

type DragKind = 'item' | 'section'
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
const scoreEl = ref<HTMLElement | null>(null)
const sortingSections = ref(false)
let sectionSortable: Sortable | null = null
const itemChipSuppressClick = ref(false)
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

/** ⌥-copy для чипов */
const isCopyDragActive = computed(() => drag.value?.kind === 'item')
const {
  wantsCopy: dragWantsCopy,
  isDuplicating: isDragDuplicating,
  armFromPointerEvent: armDragCopyFromPointer,
  reset: resetDragCopyModifier,
} = useCopyDragModifier(isCopyDragActive)

watch(dragWantsCopy, (on) => {
  if (!on || !drag.value || drag.value.duplicate) return
  if (drag.value.kind !== 'item') return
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
        '.chord-kb-dock',
        '.chord-kb',
        '.chart-note-sheet',
        '.chart-editor__score',
        '.chart-editor__add-sections',
        '.chart-type-menu',
        '.song-form-cta',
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
  if (
    (target as Element).closest?.(
      '.chart-type-menu, .chart-section__badge, .chart-section__handle',
    )
  ) {
    return
  }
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

/** Backspace: выделенный чип или элемент сразу перед кареткой */
function onKeyboardBackspace() {
  const sel = selected.value
  if (!sel) return
  if (sel.itemId) {
    onRemoveItem(sel.sectionId, sel.barId, sel.itemId)
    haptics.warning()
    return
  }
  if (sel.insertIndex <= 0) return
  const bar = currentChart().sections
    .find((s) => s.id === sel.sectionId)
    ?.bars.find((b) => b.id === sel.barId)
  const prev = bar?.items[sel.insertIndex - 1]
  if (!prev) return
  onRemoveItem(sel.sectionId, sel.barId, prev.id)
  haptics.warning()
}

const canKeyboardBackspace = computed(() => {
  const sel = selected.value
  if (!sel) return false
  if (sel.itemId) return true
  return sel.insertIndex > 0
})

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
  dropHint.value = itemDropHintFromBar(bar, clientX, clientY, drag.value.itemId)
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

function destroySectionSortable() {
  sectionSortable?.destroy()
  sectionSortable = null
}

function setupSectionSortable() {
  if (sortingSections.value) return
  destroySectionSortable()
  if (!import.meta.client || !scoreEl.value) return
  if (chart.value.sections.length < 2) return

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
    onStart: (evt) => {
      const sectionId =
        evt.item.querySelector<HTMLElement>('[data-section-id]')?.dataset.sectionId ??
        evt.item.dataset.sectionId
      if (!sectionId) return
      sortingSections.value = true
      closeTypeMenu()
      barMenuId.value = null
      drag.value = { kind: 'section', sectionId }
      dropHint.value = null
      document.documentElement.classList.add('app-drag-active')
      haptics.grab()
    },
    onChange: () => {
      haptics.tick()
    },
    onEnd: (evt) => {
      sortingSections.value = false
      document.documentElement.classList.remove('app-drag-active')
      drag.value = null
      dropHint.value = null

      const orderedIds = Array.from(
        scoreEl.value?.querySelectorAll<HTMLElement>(':scope > .chart-section-swipe') ?? [],
      )
        .map((el) => el.dataset.sectionId)
        .filter((id): id is string => Boolean(id))

      const prev = currentChart().sections.map((s) => s.id)
      const unchanged =
        orderedIds.length === prev.length && orderedIds.every((id, i) => id === prev[i])
      if (unchanged || evt.oldIndex == null || evt.newIndex == null) return
      if (evt.oldIndex === evt.newIndex) return

      commit(reorderSections(currentChart(), orderedIds))
      haptics.drop()
    },
  })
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
  clientY: number,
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

  /*
   * Wrap: чипы разных строк делят один clientX. Сначала берём строку под
   * пальцем (Y), иначе верхняя строка всегда перехватывает drop.
   */
  const yPad = 10
  let rowChips = chips.filter((chip) => {
    const r = chip.getBoundingClientRect()
    return clientY >= r.top - yPad && clientY <= r.bottom + yPad
  })
  if (!rowChips.length) {
    let nearest: HTMLElement | null = null
    let nearestDy = Infinity
    for (const chip of chips) {
      const r = chip.getBoundingClientRect()
      const dy = Math.abs(clientY - (r.top + r.bottom) / 2)
      if (dy < nearestDy) {
        nearestDy = dy
        nearest = chip
      }
    }
    if (nearest) {
      const nr = nearest.getBoundingClientRect()
      const rowMid = (nr.top + nr.bottom) / 2
      const rowTol = Math.max(nr.height, 16) * 0.65
      rowChips = chips.filter((chip) => {
        const r = chip.getBoundingClientRect()
        return Math.abs((r.top + r.bottom) / 2 - rowMid) <= rowTol
      })
    }
  }
  if (!rowChips.length) rowChips = chips

  for (let i = 0; i < rowChips.length; i++) {
    const chip = rowChips[i]!
    const rect = chip.getBoundingClientRect()
    const next = rowChips[i + 1]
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

  const last = rowChips[rowChips.length - 1]!
  return {
    sectionId,
    barId,
    index: Number(last.dataset.itemIndex ?? 0) + 1,
    edge: 'after',
    overItemId: last.dataset.itemId,
    mode: 'insert',
  }
}

function onPointerMove(e: PointerEvent) {
  if (sortingSections.value) return
  if (itemDragArmed.value && !drag.value) {
    armDragCopyFromPointer(e)
    maybeStartArmedItemDrag(e.clientX, e.clientY)
  }
  if (!drag.value) return
  if (drag.value.kind === 'section') return

  if (drag.value.kind === 'item') {
    armDragCopyFromPointer(e)
    updateItemDropHintAt(e.clientX, e.clientY)
  }
}

/** Защита от двойного pointerup+mouseup */
let dragFinishLock = false

function onPointerCancel(e: Event) {
  if (sortingSections.value) return
  if (itemDragArmed.value && !drag.value) {
    clearLongPress()
    itemDragArmed.value = null
    itemDragOrigin.value = null
    resetDragCopyModifier()
    return
  }
  // ⌥: cancel без цели — ждём mouseup; с целью — коммитим сразу
  if (drag.value?.kind === 'item' && !dropHint.value) {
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
  if (drag.value?.kind !== 'item') return
  armDragCopyFromPointer({
    altKey: e.altKey,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    pointerType: 'mouse',
  })
  if (drag.value.duplicate !== true && dragWantsCopy.value) {
    drag.value = { ...drag.value, duplicate: true }
  }
  updateItemDropHintAt(e.clientX, e.clientY)
}

function onMouseDragUp(e: MouseEvent) {
  if (itemDragArmed.value && !drag.value) {
    finishArmedItemTap()
    return
  }
  if (drag.value?.kind !== 'item') return
  finishDrag(e)
}

function onPointerUp(e?: Event) {
  if (sortingSections.value) return
  if (itemDragArmed.value && !drag.value) {
    // Мышь: selection через mouseup/click; touch — здесь
    if (e instanceof PointerEvent && e.pointerType === 'mouse') return
    finishArmedItemTap()
    return
  }
  finishDrag(e)
}

function finishDrag(e?: Event) {
  if (!drag.value || dragFinishLock) return
  // Секции — Sortable (onEnd)
  if (drag.value.kind === 'section') return
  dragFinishLock = true

  clearLongPress()
  itemDragArmed.value = null

  // Финальная точка + модификаторы с события отпускания
  let itemDragDistance = Infinity
  if (drag.value.kind === 'item' && e && 'clientX' in e) {
    const ev = e as PointerEvent | MouseEvent
    if (itemDragOrigin.value) {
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
    if (itemDragDistance < 8) {
      dropHint.value = null
    } else {
      updateItemDropHintAt(ev.clientX, ev.clientY)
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
    }
  }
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
    if (wasItemDrag) itemChipSuppressClick.value = true
    haptics.drop()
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
    onKeyboardBackspace()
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

function isItemSectionDrop(sectionId: string) {
  return (
    drag.value?.kind === 'item' &&
    dropHint.value?.mode === 'insert' &&
    dropHint.value.sectionId === sectionId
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
    return
  }
  if (!props.modelValue) return
  const collapsed = normalizeChordChart(props.modelValue)
  if (!collapsed) {
    draftChart.value = props.modelValue
    return
  }
  draftChart.value = collapsed
  const needsCollapse = props.modelValue.sections.some((s) => s.bars.length !== 1)
  if (needsCollapse) emit('update:modelValue', collapsed)
})

watch(
  [
    scoreEl,
    // Membership only — порядок меняет Sortable mid-drag
    () =>
      chart.value.sections
        .map((s) => s.id)
        .slice()
        .sort()
        .join(',') ?? '',
  ],
  async () => {
    await nextTick()
    setupSectionSortable()
  },
)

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
      'chart-editor--dragging': Boolean(drag) || sortingSections,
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
        v-for="(section, sectionIndex) in chart.sections"
        :key="section.id"
        class="chart-section-swipe"
        :data-section-id="section.id"
        :disabled="Boolean(drag) || sortingSections"
        :end-actions="sectionSwipeActions"
        @action="onSectionSwipeAction(section.id, $event)"
      >
        <section
          class="chart-section"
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
            :aria-label="t('chart.sectionTypeAria', { title: autoSectionTitle(section.id) })"
            aria-haspopup="menu"
            @click="onSectionBadgeClick($event, section.id)"
          >
            <span class="chart-section__dot" aria-hidden="true" />
            <span>{{ autoSectionTitle(section.id) }}</span>
          </button>
          <button
            type="button"
            class="chart-section__handle"
            :aria-label="t('chart.moveSection')"
          >
            <AppIcon :name="icons.grip" size="1rem" />
          </button>
        </header>

        <div
          v-if="!section.bars.length || sectionShowsEmptyCta(section.id)"
          class="chart-section__empty"
        >
          <div
            v-if="drag?.kind === 'item'"
            class="chart-section__drop"
            :class="{ 'chart-section__drop--on': isItemSectionDrop(section.id) }"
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

        <div v-else-if="section.bars[0]" class="chart-section__flow">
          <div
            class="chart-bar"
            :class="{
              'chart-bar--selected': isBarSelected(section.id, section.bars[0].id),
              'chart-bar--empty': !section.bars[0].items.length,
            }"
            data-drop-bar
            :data-section-id="section.id"
            :data-bar-id="section.bars[0].id"
            data-bar-index="0"
            :data-item-count="section.bars[0].items.length"
            @click="selectBar(section.id, section.bars[0].id, section.bars[0].items.length)"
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
                :class="{ 'chart-bar__items--dragging': drag?.kind === 'item' }"
              >
                <button
                  type="button"
                  class="chart-caret-slot"
                  :class="{
                    'chart-caret-slot--on': isInsertActive(section.id, section.bars[0].id, 0),
                  }"
                  data-insert-slot
                  :data-bar-id="section.bars[0].id"
                  data-index="0"
                  :aria-label="t('chart.addChord')"
                  @click.stop="selectInsert(section.id, section.bars[0].id, 0)"
                >
                  <span
                    v-if="isInsertActive(section.id, section.bars[0].id, 0)"
                    class="chart-caret"
                    aria-hidden="true"
                  />
                </button>

                <template
                  v-for="(item, itemIndex) in section.bars[0].items"
                  :key="item.id"
                >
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
                    :data-bar-id="section.bars[0].id"
                    :data-item-index="itemIndex"
                    @pointerdown.stop="
                      startItemDrag(
                        section.id,
                        section.bars[0]!.id,
                        item.id,
                        itemIndex,
                        $event,
                      )
                    "
                    @dragstart.prevent
                    @click.stop="
                      onItemChipClick(
                        section.id,
                        section.bars[0]!.id,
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
                        section.id,
                        section.bars[0].id,
                        itemIndex + 1,
                      ),
                    }"
                    data-insert-slot
                    :data-bar-id="section.bars[0].id"
                    :data-index="itemIndex + 1"
                    :aria-label="t('chart.insertHere')"
                    @click.stop="
                      selectInsert(section.id, section.bars[0]!.id, itemIndex + 1)
                    "
                  >
                    <span
                      v-if="
                        isInsertActive(section.id, section.bars[0].id, itemIndex + 1)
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

    <div v-if="showConvert || showReconvert" class="chart-editor__banner">
      <p>{{ showConvert ? t('chart.convertAsk') : t('chart.reconvertAsk') }}</p>
      <button type="button" class="chart-editor__banner-btn" @click="convertLegacy">
        {{ showConvert ? t('chart.convert') : t('chart.reconvert') }}
      </button>
    </div>

    <ChordKeyboard
      :open="keyboardOpen"
      :song-key="songKey"
      :can-backspace="canKeyboardBackspace"
      @close="closeChrome"
      @chord="onChord"
      @annotation="onAnnotation"
      @backspace="onKeyboardBackspace"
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
.chart-section-swipe--fallback,
.chart-section-swipe.sortable-fallback {
  z-index: 40;
  overflow: visible;
  border-radius: var(--app-radius-lg);
  background: transparent;
  box-shadow: none;
  list-style: none;
  pointer-events: none;
  opacity: 1;
}

.chart-section-swipe--fallback :deep(.swipe-delete),
.chart-section-swipe--fallback :deep(.swipe-delete__content),
.chart-section-swipe.sortable-fallback :deep(.swipe-delete),
.chart-section-swipe.sortable-fallback :deep(.swipe-delete__content) {
  overflow: visible;
  border-radius: var(--app-radius-lg);
  background: transparent;
}

.chart-section-swipe--fallback :deep(.chart-section),
.chart-section-swipe.sortable-fallback :deep(.chart-section) {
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

.chart-section-swipe--fallback :deep(.swipe-delete__action),
.chart-section-swipe--fallback :deep(.swipe-delete__panel),
.chart-section-swipe.sortable-fallback :deep(.swipe-delete__action),
.chart-section-swipe.sortable-fallback :deep(.swipe-delete__panel) {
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
