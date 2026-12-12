<script setup lang="ts">
import type { ChordChart } from '~~/shared/types'
import {
  SECTION_ACCENT_VAR,
  SECTION_COLOR_VAR,
  collapseIdenticalSections,
  readChordRomanView,
  sectionAutoTitle,
  writeChordRomanView,
} from '~/utils/music/chart'
import { chordToRoman } from '~/utils/music/roman'
import { icons } from '~/utils/icons'

export type StagePlaylistInfo = {
  index: number
  total: number
  canPrev: boolean
  canNext: boolean
}

const { t } = useAppLocale()

const props = withDefaults(
  defineProps<{
    chart: ChordChart
    fullscreen?: boolean
    /** Название текущей песни — в фуллскрине */
    title?: string
    /** BPM label справа от S/M/L */
    tempo?: string | null
    /** Meter справа от S/M/L */
    meter?: string | null
    /** Контекст сет-листа: позиция и возможность листания */
    playlist?: StagePlaylistInfo | null
    /** Личные заметки к секциям (ключ = ChartSection.id) */
    sectionNotes?: Record<string, string>
    /** Можно открывать редактирование личных заметок */
    notesEditable?: boolean
    /** Текущая тональность отображаемых аккордов — для римских ступеней */
    songKey?: string | null
  }>(),
  {
    title: undefined,
    tempo: undefined,
    meter: undefined,
    playlist: undefined,
    sectionNotes: () => ({}),
    notesEditable: false,
    songKey: null,
  },
)

const factsVisible = computed(() => Boolean(props.tempo || props.meter))

const emit = defineEmits<{
  'update:fullscreen': [value: boolean]
  prev: []
  next: []
  'edit-section-note': [payload: { sectionId: string; label: string }]
}>()

function sectionNoteText(sectionId: string) {
  return props.sectionNotes[sectionId]?.trim() || ''
}

function onEditSectionNote(sectionId: string) {
  if (!props.notesEditable) return
  emit('edit-section-note', {
    sectionId,
    label: autoSectionTitle(sectionId),
  })
}

const { styleVars: stageStyleVars, syncFromStorage: syncStageSize } = useStageChordSize()
const haptics = useHaptics()
const romanOn = ref(false)
const fsRoot = ref<HTMLElement | null>(null)

function syncRomanView() {
  romanOn.value = readChordRomanView()
}

function toggleRomanView() {
  romanOn.value = !romanOn.value
  writeChordRomanView(romanOn.value)
  haptics.selection()
}

function displayChord(symbol: string) {
  if (!romanOn.value) return symbol
  return chordToRoman(symbol, props.songKey || 'C')
}
/**
 * KeepAlive + Teleport: при уходе на другую песню оверлей остаётся в `.app-shell`
 * и перехватывает клики. Показываем FS только пока страница активна.
 */
const pageActive = ref(true)

const showFullscreen = computed(() => Boolean(props.fullscreen && pageActive.value))

function setFullscreen(value: boolean) {
  emit('update:fullscreen', value)
}

function sectionLabel(type: string) {
  return t(`chart.section.${type}`)
}

function autoSectionTitle(sectionId: string) {
  return sectionAutoTitle(props.chart.sections, sectionId, sectionLabel)
}

/** Повтор того же типа с тем же рядом аккордов на сцене не показываем */
const stageSections = computed(() => collapseIdenticalSections(props.chart.sections))

const showPlaylistNav = computed(
  () => Boolean(props.playlist && props.playlist.total > 1),
)

function goPrev() {
  if (!props.playlist?.canPrev) return
  emit('prev')
}

function goNext() {
  if (!props.playlist?.canNext) return
  emit('next')
}

/* —— только горизонтальное листание сет-листа в фуллскрине —— */
const SWIPE_MIN = 48
const WHEEL_STEP = 80

let touchX = 0
let touchY = 0
let touchActive = false
/** Захватили горизонтальный жест — не отдаём скроллу */
let touchLockedH = false
let wheelAcc = 0
let wheelResetTimer = 0

function isUiControlTarget(target: EventTarget | null) {
  return target instanceof Element && Boolean(target.closest('button, a, input, textarea, select'))
}

function onTouchStart(event: TouchEvent) {
  if (!showPlaylistNav.value || !showFullscreen.value) return
  // Тап по ←/→ и тулбару — не начинаем свайп (иначе preventDefault съедает click)
  if (isUiControlTarget(event.target)) {
    touchActive = false
    touchLockedH = false
    return
  }
  const t0 = event.touches[0]
  if (!t0) return
  touchActive = true
  touchLockedH = false
  touchX = t0.clientX
  touchY = t0.clientY
}

function onTouchMove(event: TouchEvent) {
  if (!touchActive || !showPlaylistNav.value) return
  const t0 = event.touches[0]
  if (!t0) return
  const dx = t0.clientX - touchX
  const dy = t0.clientY - touchY
  if (!touchLockedH) {
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
    // Горизонталь доминирует → листание песен
    if (Math.abs(dx) >= Math.abs(dy)) {
      touchLockedH = true
    } else {
      // Вертикаль — обычный скролл аккордов
      touchActive = false
      return
    }
  }
  event.preventDefault()
}

function onTouchEnd(event: TouchEvent) {
  if (!touchActive || !showPlaylistNav.value) return
  touchActive = false
  const wasLocked = touchLockedH
  touchLockedH = false
  const t0 = event.changedTouches[0]
  if (!t0) return
  const dx = t0.clientX - touchX
  const dy = t0.clientY - touchY
  if (Math.abs(dx) < SWIPE_MIN) return
  if (!wasLocked && Math.abs(dx) < Math.abs(dy)) return
  // ← следующий, → предыдущий
  if (dx < 0) goNext()
  else goPrev()
}

function onWheel(event: WheelEvent) {
  if (!showPlaylistNav.value || !showFullscreen.value) return

  // Только горизонталь / Shift+колёсико — без вертикальной перемотки песен
  const horizontal =
    Math.abs(event.deltaX) > Math.abs(event.deltaY) * 0.85 ||
    (event.shiftKey && Math.abs(event.deltaY) > 0)
  if (!horizontal) return

  const delta =
    event.shiftKey && Math.abs(event.deltaX) < 1 ? event.deltaY : event.deltaX
  wheelAcc += delta
  window.clearTimeout(wheelResetTimer)
  wheelResetTimer = window.setTimeout(() => {
    wheelAcc = 0
  }, 120)
  if (Math.abs(wheelAcc) < WHEEL_STEP) return
  event.preventDefault()
  // natural scroll: палец влево → deltaX > 0 → next
  if (wheelAcc > 0) goNext()
  else goPrev()
  wheelAcc = 0
}

watch(showFullscreen, (open) => {
  wheelAcc = 0
  touchActive = false
  touchLockedH = false
  if (!open || !import.meta.client) return
  nextTick(() => {
    fsRoot.value?.scrollTo({ top: 0 })
  })
})

onMounted(() => {
  syncRomanView()
})

onActivated(() => {
  pageActive.value = true
  syncStageSize()
  syncRomanView()
})

onDeactivated(() => {
  pageActive.value = false
  touchActive = false
  touchLockedH = false
  wheelAcc = 0
})

onBeforeUnmount(() => {
  window.clearTimeout(wheelResetTimer)
})
</script>

<template>
  <div class="chord-stage" :style="stageStyleVars">
    <div class="chord-stage__toolbar">
      <StageSizeControls class="chord-stage__sizes" />
      <div class="chord-stage__mid">
        <div v-if="factsVisible" class="app-fact-row" role="group">
          <span v-if="tempo" class="app-fact app-fact--bpm">{{ tempo }}</span>
          <span v-if="meter" class="app-fact app-fact--meter">{{ meter }}</span>
        </div>
      </div>
      <div class="chord-stage__tools">
        <button
          type="button"
          class="chord-stage__fs chord-stage__roman app-ring-hover"
          :class="{ 'chord-stage__roman--on': romanOn }"
          :aria-pressed="romanOn"
          :aria-label="romanOn ? t('stage.ariaChordLetters') : t('stage.ariaChordNumerals')"
          @click="toggleRomanView"
        >
          <span class="chord-stage__roman-label" aria-hidden="true">{{ romanOn ? 'I' : 'C' }}</span>
        </button>
        <button
          type="button"
          class="chord-stage__fs app-ring-hover"
          :aria-label="t('stage.ariaFullscreen')"
          @click="setFullscreen(true)"
        >
          <AppIcon :name="icons.fullscreen" size="1.15rem" />
        </button>
      </div>
    </div>

    <div class="chord-stage__body">
      <section
        v-for="section in stageSections"
        :key="section.id"
        class="chord-stage__section"
        :class="{ 'chord-stage__section--note-add': notesEditable && !sectionNoteText(section.id) }"
        :style="{
          '--section-wash': SECTION_COLOR_VAR[section.type] ?? SECTION_COLOR_VAR.custom,
          '--section-accent': SECTION_ACCENT_VAR[section.type] ?? SECTION_ACCENT_VAR.custom,
          background: 'var(--section-wash)',
          borderLeftColor: 'var(--section-accent)',
        }"
      >
        <header class="chord-stage__section-head">
          <span class="chord-stage__section-label">{{ autoSectionTitle(section.id) }}</span>
          <PersonalNoteCue
            class="chord-stage__section-note"
            :class="{ 'chord-stage__section-note--add': !sectionNoteText(section.id) }"
            :text="sectionNoteText(section.id)"
            :empty-label="t('song.personalNoteSectionEmpty')"
            :interactive="notesEditable"
            compact
            @edit="onEditSectionNote(section.id)"
          />
        </header>
        <div class="chord-stage__bars">
          <div v-for="bar in section.bars" :key="bar.id" class="chord-stage__bar">
            <span class="chord-stage__pipe" aria-hidden="true" />
            <div class="chord-stage__bar-items">
              <template v-if="bar.items.length">
                <template v-for="item in bar.items" :key="item.id">
                  <span
                    v-if="item.kind === 'annotation' && item.text === '|'"
                    class="chord-stage__chip chord-stage__chip--annotation chord-stage__chip--pipe"
                    aria-hidden="true"
                  >
                    <span class="chord-stage__chip-rule" />
                  </span>
                  <span
                    v-else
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
              </template>
              <span v-else class="chord-stage__empty">·</span>
            </div>
            <span class="chord-stage__pipe" aria-hidden="true" />
          </div>
        </div>
      </section>
    </div>
  </div>

  <Teleport to=".app-shell">
    <div
      v-if="showFullscreen"
      ref="fsRoot"
      class="chord-stage chord-stage--fullscreen"
      :style="stageStyleVars"
      role="dialog"
      data-no-edge-swipe
      :aria-label="t('stage.ariaFullscreenDialog')"
      @touchstart.passive="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchEnd"
      @wheel="onWheel"
    >
      <div class="chord-stage__toolbar">
        <StageSizeControls class="chord-stage__sizes" />
        <div class="chord-stage__mid">
          <div v-if="factsVisible" class="app-fact-row" role="group">
            <span v-if="tempo" class="app-fact app-fact--bpm">{{ tempo }}</span>
            <span v-if="meter" class="app-fact app-fact--meter">{{ meter }}</span>
          </div>
        </div>
        <div class="chord-stage__tools">
          <button
            type="button"
            class="chord-stage__fs chord-stage__roman app-ring-hover"
            :class="{ 'chord-stage__roman--on': romanOn }"
            :aria-pressed="romanOn"
            :aria-label="romanOn ? t('stage.ariaChordLetters') : t('stage.ariaChordNumerals')"
            @click="toggleRomanView"
          >
            <span class="chord-stage__roman-label" aria-hidden="true">{{ romanOn ? 'I' : 'C' }}</span>
          </button>
          <button
            type="button"
            class="chord-stage__fs app-ring-hover"
            :aria-label="t('stage.ariaExitFullscreen')"
            @click="setFullscreen(false)"
          >
            <AppIcon :name="icons.fullscreenExit" size="1.15rem" />
          </button>
        </div>
      </div>

      <div
        v-if="title || showPlaylistNav"
        class="chord-stage__titlebar"
        :class="{ 'chord-stage__titlebar--solo': !showPlaylistNav }"
      >
        <button
          v-if="showPlaylistNav && playlist?.canPrev"
          type="button"
          class="chord-stage__nav app-ring-hover"
          :aria-label="t('stage.prevSong')"
          @click.stop="goPrev"
        >
          <AppIcon :name="icons.arrowLeft" size="1.15rem" />
        </button>
        <span v-else-if="showPlaylistNav" class="chord-stage__nav-spacer" aria-hidden="true" />

        <div class="chord-stage__title-block">
          <h2 v-if="title" class="chord-stage__song-title">{{ title }}</h2>
          <p v-if="playlist" class="chord-stage__song-pos">
            {{ t('stage.setlistPos', { index: playlist.index, total: playlist.total }) }}
          </p>
        </div>

        <button
          v-if="showPlaylistNav && playlist?.canNext"
          type="button"
          class="chord-stage__nav app-ring-hover"
          :aria-label="t('stage.nextSong')"
          @click.stop="goNext"
        >
          <AppIcon :name="icons.arrowRight" size="1.15rem" />
        </button>
        <span v-else-if="showPlaylistNav" class="chord-stage__nav-spacer" aria-hidden="true" />
      </div>

      <div class="chord-stage__body">
        <section
          v-for="section in stageSections"
          :key="`fs-${section.id}`"
          class="chord-stage__section"
          :class="{ 'chord-stage__section--note-add': notesEditable && !sectionNoteText(section.id) }"
          :style="{
            '--section-wash': SECTION_COLOR_VAR[section.type] ?? SECTION_COLOR_VAR.custom,
            '--section-accent': SECTION_ACCENT_VAR[section.type] ?? SECTION_ACCENT_VAR.custom,
            background: 'var(--section-wash)',
            borderLeftColor: 'var(--section-accent)',
          }"
        >
          <header class="chord-stage__section-head">
            <span class="chord-stage__section-label">{{ autoSectionTitle(section.id) }}</span>
            <PersonalNoteCue
              class="chord-stage__section-note"
              :class="{ 'chord-stage__section-note--add': !sectionNoteText(section.id) }"
              :text="sectionNoteText(section.id)"
              :empty-label="t('song.personalNoteSectionEmpty')"
              :interactive="notesEditable"
              compact
              @edit="onEditSectionNote(section.id)"
            />
          </header>
          <div class="chord-stage__bars">
            <div v-for="bar in section.bars" :key="`fs-${bar.id}`" class="chord-stage__bar">
              <span class="chord-stage__pipe" aria-hidden="true" />
              <div class="chord-stage__bar-items">
                <template v-if="bar.items.length">
                  <template v-for="item in bar.items" :key="`fs-${item.id}`">
                    <span
                      v-if="item.kind === 'annotation' && item.text === '|'"
                      class="chord-stage__chip chord-stage__chip--annotation chord-stage__chip--pipe"
                      aria-hidden="true"
                    >
                      <span class="chord-stage__chip-rule" />
                    </span>
                    <span
                      v-else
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
                </template>
                <span v-else class="chord-stage__empty">·</span>
              </div>
              <span class="chord-stage__pipe" aria-hidden="true" />
            </div>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.chord-stage {
  --stage-content: 1;
  --stage-chrome: 1;

  display: flex;
  flex-direction: column;
  gap: max(0.45rem, calc(var(--app-space-2) * var(--stage-chrome)));
}

.chord-stage--fullscreen {
  /* absolute внутри .app-shell — на ПК ширина колонки, не весь viewport */
  position: absolute;
  inset: 0;
  z-index: 80;
  width: 100%;
  max-width: 100%;
  padding-top: calc(var(--app-safe-top) + var(--app-space-3));
  padding-right: var(--app-safe-right);
  padding-bottom: var(--app-safe-bottom);
  padding-left: var(--app-safe-left);
  background: var(--app-bg);
  overflow: auto;
  gap: var(--app-space-3);
  box-sizing: border-box;
  overscroll-behavior-y: contain;
  /* pan-y: вертикальный скролл аккордов; горизонталь — наш свайп песен */
  touch-action: pan-y;
}

.chord-stage__toolbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--app-space-2);
  margin-bottom: var(--app-space-2);
}

.chord-stage__mid {
  display: flex;
  justify-content: center;
  justify-self: center;
  min-width: 0;
}

.chord-stage--fullscreen .chord-stage__toolbar {
  /* Safe уже на .chord-stage--fullscreen — без доп. top-gap */
  padding: 0 var(--app-page-inline);
}

.chord-stage__titlebar {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) 2.5rem;
  align-items: center;
  gap: var(--app-space-1);
  padding: 0 var(--app-page-inline);
}

.chord-stage__titlebar--solo {
  grid-template-columns: minmax(0, 1fr);
  padding-inline: var(--app-page-inline);
}

.chord-stage__title-block {
  min-width: 0;
  text-align: center;
}

.chord-stage__song-title {
  margin: 0;
  font-size: var(--app-text-md);
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.25;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.chord-stage__song-pos {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-2xs);
  font-weight: 650;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.chord-stage__nav,
.chord-stage__fs {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  cursor: pointer;
  transition:
    background-color var(--app-duration) var(--app-ease),
    opacity var(--app-duration) var(--app-ease),
    outline-color var(--app-duration) var(--app-ease);
}

.chord-stage__nav-spacer {
  width: 2.5rem;
  height: 2.5rem;
}

.chord-stage__body {
  display: flex;
  flex-direction: column;
  gap: max(0.55rem, calc(var(--app-space-3) * var(--stage-chrome)));
}

.chord-stage__body:has(.chord-stage__section--note-add) {
  padding-top: 0.32rem;
}

.chord-stage--fullscreen .chord-stage__body {
  padding: 0 var(--app-page-inline) var(--app-space-4);
}

.chord-stage--fullscreen .chord-stage__body:has(.chord-stage__section--note-add) {
  padding-top: 0.32rem;
}

.chord-stage__sizes {
  justify-self: start;
  width: fit-content;
  max-width: 100%;
}

.chord-stage__tools {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  flex-shrink: 0;
}

.chord-stage__fs {
  flex-shrink: 0;
}

.chord-stage__roman-label {
  font-size: 0.95rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1;
}

.chord-stage__roman--on {
  background: color-mix(in srgb, var(--app-accent) 16%, var(--app-hover));
}

.chord-stage__section {
  --app-nest-radius: var(--app-radius);
  --app-nest-pad: max(0.4rem, calc(var(--app-space-2) * var(--stage-chrome)));
  --app-nest-inner: max(0px, calc(var(--app-nest-radius) - var(--app-nest-pad)));

  position: relative;
  border-radius: var(--app-nest-radius);
  border-left: 3px solid var(--section-accent, var(--app-accent));
  padding: var(--app-nest-pad) max(0.55rem, calc(var(--app-space-3) * var(--stage-chrome)));
  overflow: hidden;
}

.chord-stage__section-head {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: max(0.12rem, calc(0.2rem * var(--stage-chrome)));
  margin-bottom: max(0.35rem, calc(var(--app-space-2) * var(--stage-chrome)));
}

.chord-stage__section-label {
  font-size: calc(var(--app-text-xs) * var(--stage-chrome));
  font-weight: 750;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.chord-stage__section--note-add {
  overflow: visible;
}

.chord-stage__section--note-add .chord-stage__section-label {
  padding-right: 1.15rem;
}

.chord-stage__section-note {
  max-width: 100%;
  text-transform: none;
  letter-spacing: -0.01em;
}

.chord-stage__section-note--add {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  translate: 16% -16%;
  background: var(--app-surface);
  box-shadow:
    0 0 0 2px var(--app-bg),
    0 0 0 3px color-mix(in srgb, var(--app-ink) 8%, transparent);
}

/* Блок аккордов — как в редакторе: полоски по краям, чипы со скруглением шкалы */
.chord-stage__bars {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: max(0.3rem, calc(0.4rem * var(--stage-chrome)));
}

.chord-stage__bar {
  --stage-chip-min-h: calc(1.85rem * var(--stage-content));

  display: flex;
  flex-wrap: nowrap;
  align-items: stretch;
  gap: max(0.22rem, calc(0.3rem * var(--stage-chrome)));
  width: fit-content;
  max-width: 100%;
  min-height: calc(var(--stage-chip-min-h) + max(0.22rem, calc(0.3rem * var(--stage-chrome))));
  padding: max(0.1rem, calc(0.15rem * var(--stage-chrome))) max(0.14rem, calc(0.2rem * var(--stage-chrome)));
  border-radius: var(--app-radius);
  background: color-mix(in srgb, var(--app-surface) 45%, transparent);
  box-sizing: border-box;
}

.chord-stage__bar-items {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: stretch;
  column-gap: max(0.22rem, calc(0.3rem * var(--stage-chrome)));
  row-gap: max(0.18rem, calc(0.25rem * var(--stage-chrome)));
  min-width: 0;
}

.chord-stage__pipe {
  flex-shrink: 0;
  align-self: stretch;
  width: 2px;
  min-height: var(--stage-chip-min-h);
  margin: 0;
  border-radius: 1px;
  background: color-mix(in srgb, var(--section-accent, var(--app-ink)) 55%, transparent);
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

/* Внутренний | — жёлтая подложка + тонкая линия с отступами */
.chord-stage__chip--pipe {
  position: relative;
  width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  min-width: max(0.85rem, calc(1rem * var(--stage-chrome)));
  padding: 0;
  box-shadow: none;
  font-size: 0;
  line-height: 0;
}

.chord-stage__chip-rule {
  position: absolute;
  top: 0.3rem;
  bottom: 0.3rem;
  left: 50%;
  width: 2px;
  margin-left: -1px;
  border-radius: 1px;
  background: var(--chart-annotation-ink);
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
