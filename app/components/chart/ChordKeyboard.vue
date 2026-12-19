<script setup lang="ts">
import type { AnnotationPreset } from '~~/shared/types'
import { ANNOTATION_PRESETS } from '~~/shared/types'
import {
  isFavoriteChord,
  pushRecentChord,
  readFavoriteChords,
  toggleFavoriteChord,
} from '~/utils/music/chart'
import { diatonicQuickChords } from '~/utils/music/diatonic'
import { parseKeyParts } from '~/utils/music/keys'
import { icons } from '~/utils/icons'
import { useAuthStore } from '~/stores/auth'
import { useKeyboardInset } from '~/composables/useKeyboardInset'

const { t } = useAppLocale()

const props = withDefaults(
  defineProps<{
    open: boolean
    /** Тональность песни (shape key) — быстрые аккорды по теории */
    songKey?: string | null
    /** Есть элемент перед кареткой / выделенный чип — стереть */
    canBackspace?: boolean
  }>(),
  { songKey: null, canBackspace: false },
)

const emit = defineEmits<{
  close: []
  chord: [symbol: string]
  annotation: [text: string, preset?: AnnotationPreset]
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

const roots = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const
const qualities = ['', 'm', '7', 'm7', 'maj7', 'sus4', 'add9', 'dim', 'aug', '6'] as const

const quickAll = computed(() => diatonicQuickChords(props.songKey || 'C'))

const root = ref('C')
const accidental = ref<'' | '#' | 'b'>('')
const quality = ref<(typeof qualities)[number]>('')
const bassRoot = ref('')
const bassAccidental = ref<'' | '#' | 'b'>('')
const customNote = ref('')

const favorites = ref<string[]>([])
const dockEl = ref<HTMLElement | null>(null)
const panelEl = ref<HTMLElement | null>(null)

const {
  trackEl: notesTrackEl,
  fadeStart: notesFadeLeft,
  fadeEnd: notesFadeRight,
  updateEdges: updateNotesEdges,
} = useScrollEdgeFade('x')

const {
  trackEl: quickTrackEl,
  fadeStart: quickFadeTop,
  fadeEnd: quickFadeBottom,
  updateEdges: updateQuickEdges,
} = useScrollEdgeFade('y')

watch(
  () => props.songKey,
  (key) => {
    const parts = parseKeyParts(key || 'C')
    root.value = parts.letter
    accidental.value = parts.accidental
    void nextTick(() => updateQuickEdges())
  },
  { immediate: true },
)

function openBuild() {
  if (tab.value === 'build') return
  tab.value = 'build'
  void nextTick(() => publishHeight())
}

function closeBuild() {
  if (tab.value !== 'build') return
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
  const insetEl = dockEl.value ?? panelEl.value
  const sheetH =
    props.open && insetEl
      ? Math.round(insetEl.getBoundingClientRect().height)
      : 0
  document.documentElement.style.setProperty('--chart-kb-inset', `${sheetH}px`)
  document.documentElement.style.setProperty('--app-composer-inset', '0px')
}

let pinnedContentScroll: number | null = null
let noteSheetUnfreezeTimer: number | null = null

function contentScroller() {
  return document.querySelector<HTMLElement>('.app-shell__content')
}

function pinContentScroll() {
  const scroller = contentScroller()
  if (!scroller || pinnedContentScroll == null) return
  if (Math.abs(scroller.scrollTop - pinnedContentScroll) > 0.5) {
    scroller.scrollTop = pinnedContentScroll
  }
}

function pinWindowScroll() {
  if (!import.meta.client) return
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
  if (document.documentElement.scrollTop) document.documentElement.scrollTop = 0
  if (document.body.scrollTop) document.body.scrollTop = 0
}

function onNoteSheetViewportPin() {
  pinWindowScroll()
  pinContentScroll()
}

function startPinContentScroll() {
  if (!import.meta.client) return
  if (noteSheetUnfreezeTimer != null) {
    window.clearTimeout(noteSheetUnfreezeTimer)
    noteSheetUnfreezeTimer = null
  }
  document.documentElement.classList.add('app-chart-note-sheet')
  pinnedContentScroll = contentScroller()?.scrollTop ?? 0
  pinContentScroll()
  pinWindowScroll()
  window.visualViewport?.removeEventListener('resize', onNoteSheetViewportPin)
  window.visualViewport?.removeEventListener('scroll', onNoteSheetViewportPin)
  window.visualViewport?.addEventListener('resize', onNoteSheetViewportPin)
  window.visualViewport?.addEventListener('scroll', onNoteSheetViewportPin)
  requestAnimationFrame(() => {
    pinContentScroll()
    pinWindowScroll()
    requestAnimationFrame(() => {
      pinContentScroll()
      pinWindowScroll()
    })
  })
  window.setTimeout(onNoteSheetViewportPin, 50)
  window.setTimeout(onNoteSheetViewportPin, 200)
}

function stopPinContentScroll() {
  pinContentScroll()
  pinWindowScroll()
  pinnedContentScroll = null
  window.visualViewport?.removeEventListener('resize', onNoteSheetViewportPin)
  window.visualViewport?.removeEventListener('scroll', onNoteSheetViewportPin)
}

function openNoteSheet() {
  startPinContentScroll()
  focusProxy.value?.focus({ preventScroll: true })
  pendingNoteFocus.value = true
  noteSheetOpen.value = true
  customNote.value = ''
  void nextTick(() => {
    publishHeight()
    kb.measure()
    pinContentScroll()
    pinWindowScroll()
  })
}

function onNoteSheetAfterEnter() {
  if (!pendingNoteFocus.value) return
  pendingNoteFocus.value = false
  void nextTick(() => {
    noteInput.value?.focus({ preventScroll: true })
    pinContentScroll()
    window.setTimeout(() => {
      noteInput.value?.focus({ preventScroll: true })
      kb.measure()
      pinContentScroll()
    }, 40)
  })
}

function closeNoteSheet() {
  const shouldUnfreeze =
    noteSheetOpen.value ||
    pinnedContentScroll != null ||
    document.documentElement.classList.contains('app-chart-note-sheet')
  pendingNoteFocus.value = false
  noteSheetOpen.value = false
  customNote.value = ''
  noteInput.value?.blur()
  focusProxy.value?.blur()
  if (!shouldUnfreeze) return
  void nextTick(() => {
    publishHeight()
    pinContentScroll()
    pinWindowScroll()
    if (noteSheetUnfreezeTimer != null) window.clearTimeout(noteSheetUnfreezeTimer)
    noteSheetUnfreezeTimer = window.setTimeout(() => {
      noteSheetUnfreezeTimer = null
      document.documentElement.classList.remove('app-chart-note-sheet')
      kb.measure()
      stopPinContentScroll()
    }, 280)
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
  if (noteSheetOpen.value) pinContentScroll()
})

const shellUiActive = ref(true)

function clearShellChrome() {
  syncShellNav(false)
  if (noteSheetUnfreezeTimer != null) {
    window.clearTimeout(noteSheetUnfreezeTimer)
    noteSheetUnfreezeTimer = null
  }
  document.documentElement.classList.remove('app-chart-note-sheet')
  stopPinContentScroll()
  document.documentElement.style.setProperty('--chart-kb-inset', '0px')
  document.documentElement.style.setProperty('--app-composer-inset', '0px')
}

onMounted(() => {
  if (props.open) syncShellNav(true)
  void nextTick(() => {
    publishHeight()
    if (dockEl.value && typeof ResizeObserver !== 'undefined') {
      panelResizeObs = new ResizeObserver(() => publishHeight())
      panelResizeObs.observe(dockEl.value)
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

    <div
      v-show="shellUiActive && open"
      ref="dockEl"
      class="chord-kb-dock"
      @pointerdown.stop
    >
      <div
        v-show="tab === 'build'"
        class="chord-kb__preview app-nest"
      >
        <strong>{{ builtSymbol }}</strong>
        <button
          type="button"
          class="chord-kb__star app-nest__inner"
          :class="{ 'chord-kb__star--on': favActive(builtSymbol) }"
          :aria-label="t('chartKb.ariaFavorite')"
          @click="toggleFav(builtSymbol)"
        >
          ★
        </button>
        <button
          type="button"
          class="chord-kb__add app-nest__inner"
          @click="emitChord(builtSymbol)"
        >
          {{ t('common.add') }}
        </button>
      </div>

      <aside
        ref="panelEl"
        class="chord-kb"
        :class="`chord-kb--${tab}`"
        :aria-label="t('chartKb.ariaPanel')"
      >
        <div class="chord-kb__chrome">
          <div class="chord-kb__top">
            <button
              v-if="tab === 'build'"
              type="button"
              class="chord-kb__close chord-kb__close--back"
              :aria-label="t('chartKb.tabChords')"
              @pointerdown.stop
              @click="closeBuild"
            >
              <AppIcon :name="icons.down" size="1.15rem" />
            </button>
            <button
              v-else
              type="button"
              class="chord-kb__close"
              :aria-label="t('common.close')"
              @pointerdown.stop
              @click="emit('close')"
            >
              <AppIcon :name="icons.down" size="1.15rem" />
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
          </div>
        </div>

        <div class="chord-kb__body">
          <!--
            Оба панели всегда в DOM: высота = сборка (база).
            Без out-in → нет схлопывания / фликов при слайде.
          -->
          <div class="chord-kb__modes">
            <div
              class="chord-kb__panel chord-kb__panel--chords"
              :class="{ 'is-on': tab === 'chords' }"
              :aria-hidden="tab !== 'chords'"
            >
              <div class="chord-kb__chords-top">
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

                <div v-if="favorites.length" class="chord-kb__block chord-kb__block--favs">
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

              <div
                class="app-v-scroll-fade chord-kb__quick-fade"
                :class="{
                  'app-v-scroll-fade--top': quickFadeTop,
                  'app-v-scroll-fade--bottom': quickFadeBottom,
                }"
              >
                <div
                  ref="quickTrackEl"
                  class="app-v-scroll-fade__track chord-kb__grid chord-kb__grid--quick"
                  @scroll.passive="updateQuickEdges"
                >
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

            <div
              class="chord-kb__panel chord-kb__panel--build"
              :class="{ 'is-on': tab === 'build' }"
              :aria-hidden="tab !== 'build'"
            >
              <div class="chord-kb__block">
                <span class="chord-kb__label">{{ t('chartKb.note') }}</span>
                <div class="chord-kb__grid chord-kb__grid--roots">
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
                <div class="chord-kb__accidentals" role="group" :aria-label="t('chartKb.note')">
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--acc"
                    :class="{ 'chord-kb__chip--on': accidental === '' }"
                    :aria-label="t('chartKb.accidentalNatural')"
                    @click="accidental = ''"
                  >
                    <AppIcon :name="icons.none" size="1.05rem" />
                  </button>
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--acc"
                    :class="{ 'chord-kb__chip--on': accidental === '#' }"
                    @click="accidental = '#'"
                  >
                    ♯
                  </button>
                  <button
                    type="button"
                    class="chord-kb__chip chord-kb__chip--acc"
                    :class="{ 'chord-kb__chip--on': accidental === 'b' }"
                    @click="accidental = 'b'"
                  >
                    ♭
                  </button>
                </div>
              </div>

              <div class="chord-kb__split">
                <div class="chord-kb__block chord-kb__block--quality">
                  <span class="chord-kb__label">{{ t('chartKb.quality') }}</span>
                  <div class="chord-kb__grid chord-kb__grid--quality">
                    <button
                      v-for="q in qualities"
                      :key="q || 'none'"
                      type="button"
                      class="chord-kb__chip"
                      :class="{ 'chord-kb__chip--on': quality === q }"
                      :aria-label="q ? undefined : t('chartKb.accidentalNatural')"
                      @click="quality = q"
                    >
                      <AppIcon v-if="!q" :name="icons.none" size="1.05rem" />
                      <template v-else>{{ q }}</template>
                    </button>
                  </div>
                </div>

                <div class="chord-kb__block chord-kb__block--bass">
                  <span class="chord-kb__label">{{ t('chartKb.bass') }}</span>
                  <!-- 10 чипов → 5×2, высота как у quality -->
                  <div class="chord-kb__grid chord-kb__grid--bass">
                    <button
                      type="button"
                      class="chord-kb__chip"
                      :class="{ 'chord-kb__chip--on': !bassRoot }"
                      :aria-label="t('chartKb.bassNone')"
                      @click="bassRoot = ''; bassAccidental = ''"
                    >
                      <AppIcon :name="icons.none" size="1.05rem" />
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
                    <button
                      type="button"
                      class="chord-kb__chip chord-kb__chip--acc"
                      :class="{ 'chord-kb__chip--on': bassRoot && bassAccidental === '#' }"
                      :disabled="!bassRoot"
                      @click="bassAccidental = bassAccidental === '#' ? '' : '#'"
                    >
                      ♯
                    </button>
                    <button
                      type="button"
                      class="chord-kb__chip chord-kb__chip--acc"
                      :class="{ 'chord-kb__chip--on': bassRoot && bassAccidental === 'b' }"
                      :disabled="!bassRoot"
                      @click="bassAccidental = bassAccidental === 'b' ? '' : 'b'"
                    >
                      ♭
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>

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

.chord-kb-dock {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  pointer-events: none;
}

.chord-kb-dock > * {
  pointer-events: auto;
}

.chord-kb {
  position: relative;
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
  grid-template-columns: 2.15rem minmax(0, 1fr);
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
  background: var(--chart-pipe-bg);
}

.chord-kb__chip-rule {
  position: absolute;
  top: 0.4rem;
  bottom: 0.4rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-pipe-ink);
}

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

.chord-kb__close--back :deep(.app-icon) {
  transform: rotate(90deg);
}

.chord-kb__actions {
  display: flex;
  flex-shrink: 0;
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

.chord-kb__quick-fade {
  position: relative;
  min-height: 0;
  overflow: hidden;
}

.chord-kb__quick-fade .app-v-scroll-fade__track {
  position: absolute;
  inset: 0;
  height: auto;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.chord-kb__space {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2.35rem;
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

.chord-kb__body {
  flex: 0 0 auto;
  min-height: 0;
  overflow: visible;
}

/*
  Высота стека = панель сборки (база).
  Chords заполняет ту же высоту; spacebar внутри chords снизу.
*/
.chord-kb__modes {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
}

.chord-kb__modes > .chord-kb__panel {
  grid-column: 1;
  grid-row: 1;
  width: 100%;
  transition:
    transform 0.28s var(--app-ease-out, cubic-bezier(0.32, 0.72, 0, 1)),
    opacity 0.22s ease;
}

.chord-kb__modes > .chord-kb__panel:not(.is-on) {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transform: translateX(12%);
}

.chord-kb__modes > .chord-kb__panel--chords:not(.is-on) {
  transform: translateX(-12%);
  z-index: 0;
}

.chord-kb__modes > .chord-kb__panel--build.is-on {
  z-index: 1;
}

@media (prefers-reduced-motion: reduce) {
  .chord-kb__modes > .chord-kb__panel {
    transition: none;
  }
}

.chord-kb__panel {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.chord-kb__panel--build {
  position: relative;
  z-index: 0;
  padding-block: var(--app-space-2);
}

/*
  Высоту стека даёт build (в потоке).
  Chords — absolute на ту же площадь; mid-row 1fr = всё между top и space.
  display:grid ПОСЛЕ .chord-kb__panel, иначе flex перебивает.
*/
.chord-kb__panel--chords {
  position: absolute;
  inset: 0;
  z-index: 1;
  box-sizing: border-box;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  width: auto;
  height: auto;
  gap: var(--app-space-3);
  overflow: hidden;
}

.chord-kb__chords-top {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.chord-kb__split {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 0.45rem;
  align-items: start;
}

.chord-kb__accidentals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.35rem;
}

.chord-kb__panel--build .chord-kb__grid--roots,
.chord-kb__panel--build .chord-kb__grid--quality,
.chord-kb__panel--build .chord-kb__grid--bass {
  display: grid;
  gap: 0.35rem;
}

.chord-kb__grid--roots {
  width: 100%;
  min-width: 0;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}

/* 10 чипов → 5×2, сетка заполнена */
.chord-kb__grid--quality {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

/* 10 чипов (нет + 7 нот + ♯♭) → 5×2, как quality */
.chord-kb__grid--bass {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.chord-kb__panel--build .chord-kb__chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 0;
  min-height: 2.15rem;
  padding: 0 0.4rem;
  font-size: 0.875rem;
}

.chord-kb__split .chord-kb__chip {
  font-size: 0.75rem;
}

.chord-kb__panel--build .chord-kb__chip--acc {
  padding: 0;
}

.chord-kb__panel--build .chord-kb__chip--acc:disabled {
  opacity: 0.4;
  pointer-events: none;
}

.chord-kb__block {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.chord-kb__grid--quick {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 0.45rem;
  padding-block: 0.15rem;
}

.chord-kb__grid--quick .chord-kb__chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1 0 auto;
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
  --app-nest-radius: var(--app-radius-lg);
  --app-nest-pad: 0.22rem;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--app-nest-pad);
  width: auto;
  min-height: 2.15rem;
  margin-inline: calc(var(--app-safe-left) + var(--app-space-3))
    calc(var(--app-safe-right) + var(--app-space-3));
  margin-bottom: var(--app-space-2);
  background: var(--app-surface);
  border: var(--app-hairline) solid var(--app-border);
  box-shadow: 0 -6px 18px color-mix(in srgb, #000 8%, transparent);
}

.chord-kb__preview strong {
  flex: 1;
  min-width: 0;
  padding-inline: 0.45rem;
  font-size: var(--app-text-lg);
  font-weight: 800;
  letter-spacing: -0.03em;
}

.chord-kb__star {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.85rem;
  height: 1.85rem;
  border: 0;
  background: transparent;
  color: var(--app-faint);
  cursor: pointer;
}

.chord-kb__star--on {
  color: var(--app-warn);
}

.chord-kb__add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.85rem;
  padding: 0 0.7rem;
  border: 0;
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 750;
  cursor: pointer;
}

.chord-kb__add:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
