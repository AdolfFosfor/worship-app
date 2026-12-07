<script setup lang="ts">
import type { AnnotationPreset } from '~~/shared/types'
import { ANNOTATION_PRESETS } from '~~/shared/types'
import {
  isFavoriteChord,
  pushRecentChord,
  readFavoriteChords,
  toggleFavoriteChord,
} from '~/utils/music/chart'
import { icons } from '~/utils/icons'
import { useAuthStore } from '~/stores/auth'
import { useKeyboardInset } from '~/composables/useKeyboardInset'

const { t } = useAppLocale()

const props = withDefaults(
  defineProps<{
    open: boolean
    /** Выделен блок или чип — удаление из шапки */
    canDelete?: boolean
    /** Есть элемент перед кареткой / выделенный чип — стереть */
    canBackspace?: boolean
  }>(),
  { canDelete: false, canBackspace: false },
)

const emit = defineEmits<{
  close: []
  chord: [symbol: string]
  annotation: [text: string, preset?: AnnotationPreset]
  delete: []
  backspace: []
  caretMove: [delta: number]
}>()

/** iOS-style spacebar trackpad for caret. */
const SPACE_STEP_PX = 18
const spacePtrId = ref<number | null>(null)
const spaceOriginX = ref(0)
const spaceAcc = ref(0)

function onSpacePointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  spacePtrId.value = e.pointerId
  spaceOriginX.value = e.clientX
  spaceAcc.value = 0
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
}

function onSpacePointerMove(e: PointerEvent) {
  if (spacePtrId.value !== e.pointerId) return
  const dx = e.clientX - spaceOriginX.value
  const steps = Math.trunc(dx / SPACE_STEP_PX) - Math.trunc(spaceAcc.value / SPACE_STEP_PX)
  if (!steps) return
  spaceAcc.value = dx
  emit('caretMove', steps)
}

function onSpacePointerUp(e: PointerEvent) {
  if (spacePtrId.value !== e.pointerId) return
  ;(e.currentTarget as HTMLElement | null)?.releasePointerCapture?.(e.pointerId)
  spacePtrId.value = null
  spaceAcc.value = 0
}

const kb = useKeyboardInset()
const kbOpen = kb.open

const auth = useAuthStore()
const userId = computed(() => auth.user?.id ?? 'anon')

type Tab = 'chords' | 'build'

const tab = ref<Tab>('chords')
const noteSheetOpen = ref(false)
const pendingNoteFocus = ref(false)
const focusProxy = ref<HTMLInputElement | null>(null)
const noteInput = ref<HTMLInputElement | null>(null)
let panelResizeObs: ResizeObserver | null = null

/** Слайд при входе/выходе из Сбора */
const modeSlide = ref<'kb-mode-left' | 'kb-mode-right'>('kb-mode-left')

const roots = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const
const qualities = ['', 'm', '7', 'm7', 'maj7', 'sus4', 'add9', 'dim', 'aug', '6'] as const
const quickAll = ['G', 'C', 'D', 'Em', 'Am', 'F', 'Bm', 'A', 'E', 'Dm', 'B', 'F#m', 'Bb', 'Cm', 'Gm', 'D7']

const root = ref('G')
const accidental = ref<'' | '#' | 'b'>('')
const quality = ref<(typeof qualities)[number]>('')
const bassRoot = ref('')
const bassAccidental = ref<'' | '#' | 'b'>('')
const customNote = ref('')

const favorites = ref<string[]>([])
const panelEl = ref<HTMLElement | null>(null)

const {
  trackEl: notesTrackEl,
  fadeStart: notesFadeLeft,
  fadeEnd: notesFadeRight,
  updateEdges: updateNotesEdges,
} = useScrollEdgeFade('x')

function openBuild() {
  if (tab.value === 'build') return
  modeSlide.value = 'kb-mode-left'
  tab.value = 'build'
  void nextTick(() => publishHeight())
}

function closeBuild() {
  if (tab.value !== 'build') return
  modeSlide.value = 'kb-mode-right'
  tab.value = 'chords'
  void nextTick(() => publishHeight())
}

function refreshPrefs() {
  favorites.value = readFavoriteChords(userId.value)
}

function syncShellNav(hide: boolean) {
  if (!import.meta.client) return
  document.querySelector('.app-shell')?.classList.toggle('app-shell--chord-kb-open', hide)
}

function publishHeight() {
  if (!import.meta.client) return
  const sheetH =
    props.open && !noteSheetOpen.value && panelEl.value
      ? Math.round(panelEl.value.getBoundingClientRect().height)
      : 0
  document.documentElement.style.setProperty('--chart-kb-inset', `${sheetH}px`)
  document.documentElement.style.setProperty('--app-composer-inset', '0px')
}

const sheetStyle = computed(() => ({
  height: 'auto',
  bottom: '0px',
}))

function openNoteSheet() {
  focusProxy.value?.focus({ preventScroll: true })
  pendingNoteFocus.value = true
  noteSheetOpen.value = true
  customNote.value = ''
  void nextTick(() => {
    publishHeight()
    kb.measure()
  })
}

function onNoteSheetAfterEnter() {
  if (!pendingNoteFocus.value) return
  pendingNoteFocus.value = false
  void nextTick(() => {
    noteInput.value?.focus({ preventScroll: true })
    window.setTimeout(() => {
      noteInput.value?.focus({ preventScroll: true })
      kb.measure()
    }, 40)
  })
}

function closeNoteSheet() {
  pendingNoteFocus.value = false
  noteSheetOpen.value = false
  customNote.value = ''
  noteInput.value?.blur()
  focusProxy.value?.blur()
  void nextTick(() => {
    publishHeight()
    kb.measure()
  })
}

function confirmNoteSheet() {
  const text = customNote.value.trim()
  if (text) emit('annotation', text)
  closeNoteSheet()
}

watch(
  () => props.open,
  async (open) => {
    syncShellNav(open)
    if (open) {
      refreshPrefs()
      tab.value = 'chords'
      closeNoteSheet()
    } else {
      closeNoteSheet()
    }
    await nextTick()
    publishHeight()
  },
)

watch([tab, noteSheetOpen, kbOpen], async () => {
  await nextTick()
  publishHeight()
})

const shellUiActive = ref(true)

function clearShellChrome() {
  syncShellNav(false)
  document.documentElement.style.setProperty('--chart-kb-inset', '0px')
  document.documentElement.style.setProperty('--app-composer-inset', '0px')
}

onMounted(() => {
  if (props.open) syncShellNav(true)
  void nextTick(() => {
    publishHeight()
    if (panelEl.value && typeof ResizeObserver !== 'undefined') {
      panelResizeObs = new ResizeObserver(() => publishHeight())
      panelResizeObs.observe(panelEl.value)
    }
  })
})

onActivated(() => {
  shellUiActive.value = true
  if (props.open) {
    syncShellNav(true)
    nextTick(() => publishHeight())
  }
})

onDeactivated(() => {
  shellUiActive.value = false
  clearShellChrome()
})

onBeforeUnmount(() => {
  panelResizeObs?.disconnect()
  panelResizeObs = null
  shellUiActive.value = false
  clearShellChrome()
})

const builtSymbol = computed(() => {
  const r = `${root.value}${accidental.value}`
  const bass = bassRoot.value ? `/${bassRoot.value}${bassAccidental.value}` : ''
  return `${r}${quality.value}${bass}`
})

function emitChord(symbol: string) {
  const s = symbol.trim()
  if (!s) return
  pushRecentChord(userId.value, s)
  refreshPrefs()
  emit('chord', s)
}

function toggleFav(symbol: string) {
  favorites.value = toggleFavoriteChord(userId.value, symbol)
}

function favActive(symbol: string) {
  return isFavoriteChord(userId.value, symbol)
}
</script>

<template>
  <Teleport to=".app-shell">
    <input
      ref="focusProxy"
      class="chord-kb__focus-proxy"
      type="text"
      tabindex="-1"
      aria-hidden="true"
      inputmode="text"
      autocomplete="off"
    >

    <aside
      v-show="shellUiActive && open && !noteSheetOpen"
      ref="panelEl"
      class="chord-kb"
      :class="`chord-kb--${tab}`"
      :style="sheetStyle"
      :aria-label="t('chartKb.ariaPanel')"
      @pointerdown.stop
    >
      <div class="chord-kb__chrome">
        <div class="chord-kb__top">
          <button
            v-if="tab === 'build'"
            type="button"
            class="chord-kb__close"
            :aria-label="t('chartKb.tabChords')"
            @pointerdown.stop
            @click="closeBuild"
          >
            <AppIcon :name="icons.arrowLeft" size="1.15rem" />
          </button>
          <button
            v-else
            type="button"
            class="chord-kb__close"
            :aria-label="t('common.close')"
            @pointerdown.stop
            @click="emit('close')"
          >
            <AppIcon :name="icons.close" size="1.15rem" />
          </button>

          <div
            class="app-h-scroll-fade chord-kb__notes-fade"
            :class="{
              'app-h-scroll-fade--left': notesFadeLeft,
              'app-h-scroll-fade--right': notesFadeRight,
            }"
          >
            <div
              ref="notesTrackEl"
              class="app-h-scroll-fade__track chord-kb__notes"
              role="toolbar"
              :aria-label="t('chartKb.tabNotes')"
              @scroll.passive="updateNotesEdges"
            >
              <button
                v-for="p in ANNOTATION_PRESETS"
                :key="p.preset"
                type="button"
                class="chord-kb__chip chord-kb__chip--note"
                :class="{ 'chord-kb__chip--pipe': p.text === '|' }"
                :aria-label="p.text === '|' ? '|' : undefined"
                @pointerdown.stop
                @click="emit('annotation', p.text, p.preset)"
              >
                <span
                  v-if="p.text === '|'"
                  class="chord-kb__chip-rule"
                  aria-hidden="true"
                />
                <template v-else>{{ p.text }}</template>
              </button>
              <button
                type="button"
                class="chord-kb__chip chord-kb__chip--note chord-kb__chip--custom"
                @pointerdown.stop
                @click="openNoteSheet"
              >
                {{ t('chartKb.customNote') }}
              </button>
            </div>
          </div>

          <button
            type="button"
            class="chord-kb__delete"
            :disabled="!canDelete"
            :aria-label="t('chart.deleteBlock')"
            @pointerdown.stop
            @click="emit('delete')"
          >
            <AppIcon :name="icons.trash" size="1.15rem" />
          </button>
        </div>
      </div>

      <div class="chord-kb__body">
        <Transition :name="modeSlide" mode="out-in">
          <div v-if="tab === 'chords'" key="chords" class="chord-kb__panel">
            <div class="chord-kb__block chord-kb__block--quick">
              <div class="chord-kb__actions">
                <button
                  type="button"
                  class="chord-kb__build-cta"
                  @click="openBuild"
                >
                  <AppIcon :name="icons.buildChord" size="1.05rem" />
                  <span>{{ t('chartKb.buildChord') }}</span>
                </button>
                <button
                  type="button"
                  class="chord-kb__backspace"
                  :disabled="!canBackspace"
                  :aria-label="t('chartKb.erase')"
                  @click="emit('backspace')"
                >
                  <AppIcon :name="icons.backspace" size="1.05rem" />
                  <span>{{ t('chartKb.erase') }}</span>
                </button>
              </div>
              <div class="chord-kb__grid">
                <button
                  v-for="c in quickAll"
                  :key="`q-${c}`"
                  type="button"
                  class="chord-kb__chip"
                  @click="emitChord(c)"
                >
                  {{ c }}
                </button>
              </div>
            </div>

            <div v-if="favorites.length" class="chord-kb__block">
              <span class="chord-kb__label">{{ t('chartKb.favorites') }}</span>
              <div class="chord-kb__rail">
                <button
                  v-for="c in favorites"
                  :key="`f-${c}`"
                  type="button"
                  class="chord-kb__chip chord-kb__chip--fav"
                  @click="emitChord(c)"
                >
                  {{ c }}
                </button>
              </div>
            </div>
          </div>

          <div v-else key="build" class="chord-kb__panel">
            <div class="chord-kb__preview">
              <strong>{{ builtSymbol }}</strong>
              <button
                type="button"
                class="chord-kb__star"
                :class="{ 'chord-kb__star--on': favActive(builtSymbol) }"
                :aria-label="t('chartKb.ariaFavorite')"
                @click="toggleFav(builtSymbol)"
              >
                ★
              </button>
              <button type="button" class="chord-kb__add" @click="emitChord(builtSymbol)">
                {{ t('common.add') }}
              </button>
            </div>

            <div class="chord-kb__block">
              <span class="chord-kb__label">{{ t('chartKb.note') }}</span>
              <div class="chord-kb__note-row">
                <div class="chord-kb__roots">
                  <button
                    v-for="r in roots"
                    :key="r"
                    type="button"
                    class="chord-kb__chip"
                    :class="{ 'chord-kb__chip--on': root === r }"
                    @click="root = r"
                  >
                    {{ r }}
                  </button>
                </div>
                <div class="chord-kb__accidentals">
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--round"
                    :class="{ 'chord-kb__chip--on': accidental === '' }"
                    :aria-label="t('chartKb.accidentalNatural')"
                    @click="accidental = ''"
                  >
                    <AppIcon :name="icons.none" size="1rem" />
                  </button>
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--round"
                    :class="{ 'chord-kb__chip--on': accidental === '#' }"
                    @click="accidental = '#'"
                  >
                    ♯
                  </button>
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--round"
                    :class="{ 'chord-kb__chip--on': accidental === 'b' }"
                    @click="accidental = 'b'"
                  >
                    ♭
                  </button>
                </div>
              </div>
            </div>

            <div class="chord-kb__block">
              <span class="chord-kb__label">{{ t('chartKb.quality') }}</span>
              <div class="chord-kb__grid">
                <button
                  v-for="q in qualities"
                  :key="q || 'none'"
                  type="button"
                  class="chord-kb__chip"
                  :class="{
                    'chord-kb__chip--on': quality === q,
                    'chord-kb__chip--round': !q,
                  }"
                  @click="quality = q"
                >
                  <AppIcon v-if="!q" :name="icons.none" size="1rem" />
                  <template v-else>{{ q }}</template>
                </button>
              </div>
            </div>

            <div class="chord-kb__block">
              <span class="chord-kb__label">{{ t('chartKb.bass') }}</span>
              <div class="chord-kb__grid">
                <button
                  type="button"
                  class="chord-kb__chip chord-kb__chip--round"
                  :class="{ 'chord-kb__chip--on': !bassRoot }"
                  :aria-label="t('chartKb.bassNone')"
                  @click="bassRoot = ''; bassAccidental = ''"
                >
                  <AppIcon :name="icons.none" size="1rem" />
                </button>
                <button
                  v-for="r in roots"
                  :key="`b-${r}`"
                  type="button"
                  class="chord-kb__chip"
                  :class="{ 'chord-kb__chip--on': bassRoot === r }"
                  @click="bassRoot = r"
                >
                  /{{ r }}
                </button>
              </div>
            </div>
          </div>
        </Transition>

        <button
          type="button"
          class="chord-kb__space"
          :aria-label="t('chartKb.spaceNav')"
          @pointerdown.stop="onSpacePointerDown"
          @pointermove="onSpacePointerMove"
          @pointerup="onSpacePointerUp"
          @pointercancel="onSpacePointerUp"
        >
          <AppIcon :name="icons.swipeCaret" size="1.25rem" />
        </button>
      </div>
    </aside>

    <Transition name="chart-note-sheet" @after-enter="onNoteSheetAfterEnter">
      <div
        v-if="shellUiActive && open && noteSheetOpen"
        class="chart-note-sheet"
        role="dialog"
        aria-modal="true"
        :aria-label="t('chartKb.noteSheetTitle')"
        @pointerdown.stop
      >
        <button
          type="button"
          class="chart-note-sheet__mask"
          :aria-label="t('common.close')"
          @click="closeNoteSheet"
        />
        <div class="chart-note-sheet__panel">
          <header class="chart-note-sheet__head">
            <button
              type="button"
              class="chart-note-sheet__icon-btn"
              :aria-label="t('common.close')"
              @click="closeNoteSheet"
            >
              <AppIcon :name="icons.close" size="1.1rem" />
            </button>
            <h2 class="chart-note-sheet__title">{{ t('chartKb.noteSheetTitle') }}</h2>
            <button
              type="button"
              class="chart-note-sheet__done"
              :disabled="!customNote.trim()"
              @click="confirmNoteSheet"
            >
              {{ t('common.add') }}
            </button>
          </header>
          <div class="chart-note-sheet__body">
            <input
              ref="noteInput"
              v-model="customNote"
              class="chart-note-sheet__field"
              maxlength="32"
              :placeholder="t('chartKb.customNotePlaceholder')"
              enterkeyhint="done"
              autocomplete="off"
              @keydown.enter.prevent="confirmNoteSheet"
            >
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.chord-kb__focus-proxy {
  position: fixed;
  top: 0;
  left: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
  border: 0;
  padding: 0;
  margin: 0;
  pointer-events: none;
}

.chord-kb {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  height: auto;
  padding: 0.15rem calc(var(--app-safe-right) + var(--app-space-3))
    calc(var(--app-safe-bottom) + var(--app-space-2))
    calc(var(--app-safe-left) + var(--app-space-3));
  border-radius: var(--app-radius-xl) var(--app-radius-xl) 0 0;
  border: var(--app-hairline) solid var(--app-border);
  border-bottom: 0;
  background: var(--app-surface);
  box-shadow: 0 -10px 28px color-mix(in srgb, #000 10%, transparent);
  overflow: hidden;
  transition: none;
}

.chord-kb__chrome {
  flex-shrink: 0;
  margin-bottom: var(--app-space-3);
  padding-top: var(--app-space-2);
}

.chord-kb__top {
  display: grid;
  grid-template-columns: 2.15rem minmax(0, 1fr) 2.15rem;
  align-items: center;
  gap: var(--app-space-2);
}

.chord-kb__notes-fade {
  --app-h-scroll-fade-solid: var(--app-surface);
  --app-h-scroll-fade: 1.35rem;
  min-width: 0;
}

.chord-kb__notes {
  align-items: center;
  gap: 0.5rem;
  min-height: 2.15rem;
  padding-block: 0;
  padding-inline: 0.35rem;
  margin-inline: -0.35rem;
}

.chord-kb__notes .chord-kb__chip {
  flex-shrink: 0;
  min-height: 2.15rem;
  padding-inline: 0.8rem;
}

.chord-kb__chip--custom {
  color: var(--app-accent-text);
}

.chord-kb__chip--pipe {
  position: relative;
  width: 1.15rem;
  min-width: 1.15rem;
  padding: 0;
  font-size: 0;
  line-height: 0;
  color: transparent;
}

.chord-kb__chip-rule {
  position: absolute;
  top: 0.4rem;
  bottom: 0.4rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-annotation-ink);
}

.chord-kb__delete,
.chord-kb__close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.15rem;
  min-height: 2.15rem;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 700;
  cursor: pointer;
}

.chord-kb__delete {
  color: var(--app-destructive);
}

.chord-kb__delete:disabled {
  color: var(--app-muted);
  opacity: 0.45;
  cursor: default;
}

.chord-kb__actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem;
}

.chord-kb__build-cta,
.chord-kb__backspace {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  min-height: 2.4rem;
  margin: 0;
  padding: 0 0.85rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 700;
  letter-spacing: -0.01em;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.chord-kb__build-cta:active,
.chord-kb__backspace:active {
  transform: scale(0.96);
}

.chord-kb__backspace:disabled {
  opacity: 0.4;
  cursor: default;
  transform: none;
}

.chord-kb__space {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2.35rem;
  margin-top: var(--app-space-3);
  padding: 0 var(--app-space-3);
  border: 0;
  border-radius: var(--app-radius);
  background: var(--app-hover);
  color: var(--app-muted);
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.chord-kb__space:active {
  cursor: grabbing;
  color: var(--app-ink);
  background: color-mix(in srgb, var(--app-accent) 12%, var(--app-hover));
}

.kb-mode-left-enter-active,
.kb-mode-left-leave-active,
.kb-mode-right-enter-active,
.kb-mode-right-leave-active {
  transition:
    transform 0.28s var(--app-ease-out, cubic-bezier(0.32, 0.72, 0, 1)),
    opacity 0.22s ease;
}

.kb-mode-left-enter-from {
  transform: translateX(22%);
  opacity: 0;
}

.kb-mode-left-leave-to {
  transform: translateX(-16%);
  opacity: 0;
}

.kb-mode-right-enter-from {
  transform: translateX(-22%);
  opacity: 0;
}

.kb-mode-right-leave-to {
  transform: translateX(16%);
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .kb-mode-left-enter-active,
  .kb-mode-left-leave-active,
  .kb-mode-right-enter-active,
  .kb-mode-right-leave-active {
    transition: none;
  }
}

.chord-kb__body {
  flex: 0 0 auto;
  min-height: 0;
  overflow: visible;
}

.chord-kb__panel {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.chord-kb__note-row {
  display: flex;
  align-items: flex-start;
  gap: var(--app-space-2);
}

.chord-kb__roots {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.chord-kb__accidentals {
  display: flex;
  flex-shrink: 0;
  gap: 0.35rem;
  align-items: center;
  margin-left: auto;
}

.chord-kb__chip--round {
  width: 2rem;
  height: 2rem;
  min-height: 2rem;
  padding: 0;
  border-radius: var(--app-control-radius);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.chord-kb__block {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.chord-kb__block--quick {
  gap: 0.5rem;
}

.chord-kb__block--quick .chord-kb__grid {
  justify-content: center;
  gap: 0.45rem;
}

.chord-kb__block--quick .chord-kb__chip {
  min-height: 2.4rem;
  padding: 0 0.85rem;
  font-size: var(--app-text-md);
}

.chord-kb__label {
  font-size: 0.625rem;
  font-weight: 750;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.chord-kb__rail {
  display: flex;
  gap: 0.35rem;
  overflow-x: auto;
  padding-bottom: 0.15rem;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}

.chord-kb__rail::-webkit-scrollbar {
  display: none;
}

.chord-kb__grid {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.chord-kb__chip {
  flex-shrink: 0;
  min-height: 2rem;
  padding: 0 0.65rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 700;
  cursor: pointer;
}

.chord-kb__chip:active {
  transform: scale(0.96);
}

.chord-kb__chip--on {
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

.chord-kb__chip--fav {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--app-warn) 55%, transparent);
}

.chord-kb__chip--note {
  color: var(--chart-annotation-ink);
  background: var(--chart-annotation-bg);
}

.chart-note-sheet {
  position: absolute;
  inset: 0;
  z-index: 50;
  display: flex;
  flex-direction: column;
  pointer-events: none;
}

.chart-note-sheet__mask {
  position: absolute;
  inset: 0;
  z-index: 0;
  border: 0;
  margin: 0;
  padding: 0;
  background: color-mix(in srgb, #000 48%, transparent);
  cursor: pointer;
  pointer-events: auto;
}

.chart-note-sheet__panel {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  width: 100%;
  max-height: min(16rem, calc(var(--app-frame-height, 100lvh) * 0.38));
  padding-top: max(
    var(--app-safe-top),
    env(safe-area-inset-top, 0px),
    var(--app-overlay-gap)
  );
  padding-left: max(var(--app-safe-left), env(safe-area-inset-left, 0px));
  padding-right: max(var(--app-safe-right), env(safe-area-inset-right, 0px));
  padding-bottom: var(--app-space-3);
  border-radius: 0 0 var(--app-radius-xl) var(--app-radius-xl);
  background: var(--app-surface);
  box-shadow: 0 16px 40px color-mix(in srgb, #000 28%, transparent);
  pointer-events: auto;
}

.chart-note-sheet__head {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  flex-shrink: 0;
  min-height: 2.75rem;
  padding: var(--app-space-2) var(--app-space-3);
}

.chart-note-sheet__title {
  flex: 1;
  margin: 0;
  min-width: 0;
  font-size: var(--app-text-md);
  font-weight: 750;
  letter-spacing: -0.02em;
  color: var(--app-ink);
  text-align: center;
}

.chart-note-sheet__icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.25rem;
  height: 2.25rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-ink);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
}

.chart-note-sheet__done {
  flex-shrink: 0;
  min-height: 2.25rem;
  padding: 0 0.85rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 750;
  cursor: pointer;
}

.chart-note-sheet__done:disabled {
  opacity: 0.4;
  cursor: default;
}

.chart-note-sheet__body {
  flex: 1;
  min-height: 0;
  display: flex;
  padding: 0 var(--app-space-3);
}

.chart-note-sheet__field {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.65rem 0.75rem;
  border: var(--app-hairline) solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  font-size: 16px;
}

.chart-note-sheet-enter-active,
.chart-note-sheet-leave-active {
  transition: opacity 160ms var(--app-ease, ease);
}

.chart-note-sheet-enter-active .chart-note-sheet__panel,
.chart-note-sheet-leave-active .chart-note-sheet__panel {
  transition: transform 200ms cubic-bezier(0.32, 0.72, 0, 1);
}

.chart-note-sheet-enter-from,
.chart-note-sheet-leave-to {
  opacity: 0;
}

.chart-note-sheet-enter-from .chart-note-sheet__panel,
.chart-note-sheet-leave-to .chart-note-sheet__panel {
  transform: translateY(-12%);
}

.chord-kb__preview {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  min-height: 2.5rem;
  padding: 0.2rem 0.35rem 0.2rem 0.75rem;
  border-radius: var(--app-radius-lg);
  background: var(--app-hover);
}

.chord-kb__preview strong {
  flex: 1;
  font-size: var(--app-text-xl);
  font-weight: 800;
  letter-spacing: -0.03em;
}

.chord-kb__star {
  width: 2rem;
  height: 2rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: transparent;
  color: var(--app-faint);
  cursor: pointer;
}

.chord-kb__star--on {
  color: var(--app-warn);
}

.chord-kb__add {
  min-height: 2.5rem;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 750;
  cursor: pointer;
}

.chord-kb__add:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
