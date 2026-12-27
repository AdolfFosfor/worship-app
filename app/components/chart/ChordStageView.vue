<script setup lang="ts">
import type { ChordChart } from '~~/shared/types'
import type { StagePlaylistInfo } from '~/components/chart/StageShell.vue'
import {
  collapseIdenticalSections,
  readChordRomanView,
  sectionAutoTitle,
  sectionStyle,
  writeChordRomanView,
} from '~/utils/music/chart'

const props = withDefaults(
  defineProps<{
    chart: ChordChart
    /** Название текущей песни — в фуллскрине */
    title?: string
    /** BPM label в центре тулбара */
    tempo?: string | null
    /** Meter в центре тулбара */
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
    songKey: null,
  },
)

const fullscreen = defineModel<boolean>('fullscreen', { default: false })

const emit = defineEmits<{
  prev: []
  next: []
  'edit-section-note': [payload: { sectionId: string; label: string }]
}>()

const { t } = useAppLocale()
const haptics = useHaptics()
const romanOn = ref(readChordRomanView())

onActivated(() => {
  romanOn.value = readChordRomanView()
})

function toggleRomanView() {
  romanOn.value = !romanOn.value
  writeChordRomanView(romanOn.value)
  haptics.tick()
}

function sectionLabel(type: string) {
  return t(`chart.section.${type}`)
}

/** Повтор того же типа с тем же рядом аккордов на сцене не показываем */
const stageSections = computed(() =>
  collapseIdenticalSections(props.chart.sections).map((section) => {
    const note = props.sectionNotes[section.id]?.trim() || ''
    return {
      section,
      label: sectionAutoTitle(props.chart.sections, section.id, sectionLabel),
      note,
      canAddNote: props.notesEditable && !note && !fullscreen.value,
      style: sectionStyle(section.type),
    }
  }),
)

function onEditSectionNote(sectionId: string, label: string) {
  if (props.notesEditable) emit('edit-section-note', { sectionId, label })
}
</script>

<template>
  <StageShell
    v-model:fullscreen="fullscreen"
    :title="title"
    :playlist="playlist"
    @prev="emit('prev')"
    @next="emit('next')"
  >
    <template #center>
      <SongFacts :tempo="tempo" :meter="meter" />
    </template>
    <template #tools>
      <button
        type="button"
        class="stage-btn app-ring-hover"
        :class="{ 'chord-stage__roman--on': romanOn }"
        :aria-pressed="romanOn"
        data-haptic="off"
        :aria-label="romanOn ? t('stage.ariaChordLetters') : t('stage.ariaChordNumerals')"
        @click="toggleRomanView"
      >
        <span class="chord-stage__roman-label" aria-hidden="true">{{ romanOn ? 'I' : 'C' }}</span>
      </button>
    </template>

    <section
      v-for="item in stageSections"
      :key="item.section.id"
      class="chord-stage__section"
      :class="{ 'chord-stage__section--note-add': item.canAddNote }"
      :style="item.style"
    >
      <header class="chord-stage__section-head">
        <span class="chord-stage__section-label">{{ item.label }}</span>
        <PersonalNoteCue
          v-if="item.note || item.canAddNote"
          class="chord-stage__section-note"
          :class="{ 'chord-stage__section-note--add': !item.note }"
          :text="item.note"
          :empty-label="t('song.personalNoteSectionEmpty')"
          :interactive="notesEditable"
          compact
          @edit="onEditSectionNote(item.section.id, item.label)"
        />
      </header>
      <div class="chord-stage__bars">
        <ChordStageBar
          v-for="bar in item.section.bars"
          :key="bar.id"
          :bar="bar"
          :roman-on="romanOn"
          :song-key="songKey"
        />
      </div>
    </section>
  </StageShell>
</template>

<style scoped>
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
  background: var(--section-wash);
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
  color: var(--section-accent, var(--app-section-header));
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
</style>
