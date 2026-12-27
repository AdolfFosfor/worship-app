<script setup lang="ts">
import type { SongInput, SongLyricsDoc } from '~~/shared/types'
import type { PlainSheetImportMeta } from '~/components/lyrics/PlainChordSheetEditor.vue'
import { parsePlainLyrics, serializeLyricsDoc, type SongViewMode } from '~/utils/music/lyrics'
import {
  SONG_METERS,
  SONG_TAG_MAX,
  SONG_THEMES,
  SONG_TYPES,
  maskTimeSignatureInput,
  normalizeSongTags,
  normalizeTimeSignature,
  sameSongTag,
} from '~~/shared/songs/library'
import {
  formatKeyDisplay,
  isRelativeMajorMinorPair,
  keyDistance,
  relativeKey,
} from '~/utils/music/keys'
import { transposeChart } from '~/utils/music/chart'
import { transposeText } from '~/utils/music/transpose'
import { guessPlainSheetKey, transposePlainSheet } from '~/utils/music/plainChordSheet'
import { plainSheetKey } from '~/utils/music/displayMode'
import { icons } from '~/utils/icons'

const { t, songTypeLabel, songThemeLabel } = useAppLocale()
const workspace = useWorkspaceStore()
const plainMode = computed(() => workspace.baktishtStyle)

const props = withDefaults(
  defineProps<{
    modelValue: SongInput
    submitLabel?: string
    busy?: boolean
    /** false — скрыть CTA сохранения (например, нет изменений на edit). */
    showSave?: boolean
  }>(),
  {
    submitLabel: undefined,
    busy: false,
    showSave: true,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: SongInput]
  submit: []
}>()

function update(partial: Partial<SongInput>) {
  emit('update:modelValue', { ...props.modelValue, ...partial })
}

function patch<K extends keyof SongInput>(key: K, value: SongInput[K]) {
  emit('update:modelValue', { ...props.modelValue, [key]: value })
}

const activeKey = computed(() =>
  plainMode.value ? plainSheetKey(props.modelValue) : props.modelValue.key,
)

let plainAnchor: { source: string; sourceKey: string; output: string; outputKey: string } | null = null

/** Смена тональности транспонирует только содержимое активного режима. */
function onKeyChange(nextKey: string) {
  const prev = activeKey.value
  if (plainMode.value) {
    if (!nextKey) return
    const sheet = props.modelValue.chordSheet
    if (!sheet) {
      patch('chordSheetKey', nextKey)
      return
    }
    // Всегда транспонируем от исходного листа, чтобы сдвиги туда-обратно не накапливались
    if (!plainAnchor || plainAnchor.output !== sheet || plainAnchor.outputKey !== prev) {
      plainAnchor = { source: sheet, sourceKey: prev, output: sheet, outputKey: prev }
    }
    if (isRelativeMajorMinorPair(prev, nextKey)) {
      plainAnchor.sourceKey = relativeKey(plainAnchor.sourceKey)
    }
    const steps = keyDistance(plainAnchor.sourceKey, nextKey)
    const next = steps ? transposePlainSheet(plainAnchor.source, steps, nextKey) : plainAnchor.source
    plainAnchor.output = next
    plainAnchor.outputKey = nextKey
    update({
      chordSheetKey: nextKey,
      chordSheet: next,
    })
    return
  }
  // Параллельные C↔Am: те же аккорды, только смена лада — без транспонирования
  if (!nextKey || nextKey === prev || isRelativeMajorMinorPair(prev, nextKey)) {
    patch('key', nextKey)
    return
  }
  const steps = keyDistance(prev, nextKey)
  const chart = props.modelValue.chordChart
  update({
    key: nextKey,
    chordChart: chart ? transposeChart(chart, steps) : chart,
    chords: props.modelValue.chords
      ? transposeText(props.modelValue.chords, steps)
      : props.modelValue.chords,
  })
}

const plainSheet = computed(() => props.modelValue.chordSheet ?? '')
const importSlotId = `song-import-${useId()}`

function onPlainSheetUpdate(text: string) {
  update({
    chordSheet: text,
    chordSheetKey: plainSheetKey(props.modelValue),
  })
}

function onPlainSheetImport(text: string, meta?: PlainSheetImportMeta) {
  const current = props.modelValue
  emit('update:modelValue', {
    ...current,
    title: current.title.trim() ? current.title : (meta?.title ?? current.title),
    artist: current.artist?.trim() ? current.artist : (meta?.artist ?? current.artist),
    chordSheet: text,
    chordSheetKey: meta?.key ?? guessPlainSheetKey(text) ?? plainSheetKey(current),
  })
}

const contentMode = ref<SongViewMode>('chart')

const hasLyricsContent = computed(() =>
  Boolean(props.modelValue.lyrics?.trim())
  || Boolean(props.modelValue.lyricsDoc?.blocks.some((b) => b.lines.some((l) => l.text.trim()))),
)

const contentModeOptions = computed(() => [
  { value: 'chart' as const, label: t('song.viewChart') },
  { value: 'lyrics' as const, label: t('song.viewLyrics') },
])

const lyricsDocForEditor = computed<SongLyricsDoc | null>(() => {
  if (props.modelValue.lyricsDoc?.blocks.length) return props.modelValue.lyricsDoc
  const plain = props.modelValue.lyrics?.trim()
  if (!plain) return null
  return parsePlainLyrics(plain, props.modelValue.chordChart ?? null, null)
})

watch(hasLyricsContent, (has) => {
  if (!has && contentMode.value === 'lyrics') contentMode.value = 'chart'
})

function onLyricsDocUpdate(doc: SongLyricsDoc) {
  if (!doc.blocks.length) {
    update({
      lyrics: null,
      lyricsDoc: null,
    })
    contentMode.value = 'chart'
    return
  }
  update({
    lyricsDoc: doc,
    lyrics: serializeLyricsDoc(doc),
  })
}

function setContentMode(mode: SongViewMode) {
  if (mode === 'lyrics' && !props.modelValue.lyricsDoc?.blocks.length && lyricsDocForEditor.value) {
    onLyricsDocUpdate(lyricsDocForEditor.value)
  }
  contentMode.value = mode
}

const canSubmit = computed(
  () => props.modelValue.title.trim().length > 0 && Boolean(props.modelValue.key),
)

const canSave = computed(() => props.showSave && canSubmit.value && !props.busy)

function submit() {
  if (canSave.value) emit('submit')
}

const bpmSummary = computed(() => {
  const bpm = props.modelValue.bpm
  return bpm == null ? null : `${bpm} ${t('song.bpmUnit')}`
})

const meterSummary = computed(() => normalizeTimeSignature(props.modelValue.timeSignature))

type TagKind = 'types' | 'themes'

const TAG_GROUPS = {
  types: { base: SONG_TYPES as readonly string[], label: songTypeLabel, tone: 'type', placeholder: 'song.typePlaceholder' },
  themes: { base: SONG_THEMES as readonly string[], label: songThemeLabel, tone: 'theme', placeholder: 'song.themePlaceholder' },
} as const

function selectedTags(kind: TagKind): string[] {
  return props.modelValue[kind] ?? []
}

const libraryTags = computed(() =>
  (['types', 'themes'] as const).flatMap((kind) =>
    selectedTags(kind).map((tag) => ({
      kind,
      tag,
      tone: TAG_GROUPS[kind].tone,
      label: TAG_GROUPS[kind].label(tag),
    })),
  ),
)

function tagOptions(kind: TagKind): string[] {
  const { base } = TAG_GROUPS[kind]
  return [...base, ...selectedTags(kind).filter((tag) => !base.includes(tag))]
}

function toggleTag(kind: TagKind, tag: string) {
  const current = selectedTags(kind)
  const next = current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]
  patch(kind, normalizeSongTags(next))
}

function addCustomTag(kind: TagKind) {
  const { base, label } = TAG_GROUPS[kind]
  const raw = sheetDraft.value.trim()
  sheetDraft.value = ''
  if (!raw || raw.length > SONG_TAG_MAX) return
  const tag = base.find((id) => raw.toLowerCase() === id || sameSongTag(raw, label(id))) ?? raw
  const current = selectedTags(kind)
  if (current.some((item) => sameSongTag(item, tag))) {
    if (kind === 'types') closeSheet()
    return
  }
  patch(kind, normalizeSongTags([...current, tag]))
  closeSheet()
}

const meterOptions = computed(() => {
  const current = meterSummary.value
  const base: string[] = [...SONG_METERS]
  return current && !base.includes(current) ? [...base, current] : base
})

function selectMeter(signature: string) {
  const current = props.modelValue.timeSignature ?? null
  patch('timeSignature', current === signature ? null : signature)
  closeSheet()
}

function onMeterDraftInput(event: Event) {
  const el = event.target as HTMLInputElement
  const next = maskTimeSignatureInput(el.value)
  sheetDraft.value = next
  if (el.value !== next) el.value = next
}

function onMeterKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    addCustomMeter()
    return
  }
  if (event.key !== 'Backspace') return
  const el = event.target as HTMLInputElement
  const value = sheetDraft.value
  const start = el.selectionStart ?? 0
  const end = el.selectionEnd ?? 0
  if (start !== end || start !== value.length) return
  const slash = value.indexOf('/')
  // Последняя цифра знаменателя или хвостовой `/` → сразу к числителю: 12/8 → 12
  if (slash >= 0 && value.length <= slash + 2) {
    event.preventDefault()
    sheetDraft.value = value.slice(0, slash)
    void nextTick(() => el.setSelectionRange(slash, slash))
  }
}

function addCustomMeter() {
  const signature = normalizeTimeSignature(sheetDraft.value)
  sheetDraft.value = ''
  if (!signature) return
  patch('timeSignature', signature)
  closeSheet()
}

export type SongExtraKind = 'lyrics' | 'youtube' | 'bpm' | 'types' | 'themes' | 'meter' | 'key'

const sheetKind = ref<SongExtraKind | null>(null)
const sheetDraft = ref('')
const sheetFields = new Map<SongExtraKind, HTMLElement>()

function sheetFieldRef(kind: SongExtraKind) {
  return (el: unknown) => {
    if (el instanceof HTMLElement) sheetFields.set(kind, el)
    else sheetFields.delete(kind)
  }
}

const sheetFieldRefs = {
  lyrics: sheetFieldRef('lyrics'),
  youtube: sheetFieldRef('youtube'),
  bpm: sheetFieldRef('bpm'),
  types: sheetFieldRef('types'),
  themes: sheetFieldRef('themes'),
  meter: sheetFieldRef('meter'),
}

const SHEET_CONFIG: Record<SongExtraKind, {
  aria: string
  confirm: string
  expanded?: boolean
  focus?: boolean
}> = {
  lyrics: { aria: 'song.sheetLyrics', confirm: 'song.lyricsApply', expanded: true, focus: true },
  youtube: { aria: 'song.sheetYoutube', confirm: 'common.save', focus: true },
  bpm: { aria: 'song.sheetBpm', confirm: 'common.save', focus: true },
  types: { aria: 'song.fieldTypes', confirm: 'common.done', expanded: true, focus: true },
  themes: { aria: 'song.fieldThemes', confirm: 'common.done', expanded: true, focus: true },
  // Размер — сначала чипы; кастомный ввод без автофокуса.
  meter: { aria: 'song.fieldMeter', confirm: 'common.done', expanded: true },
  key: { aria: 'song.fieldKey', confirm: 'common.save' },
}
/** Держит soft KB в цепочке user-gesture до after-enter реального поля. */
const focusProxy = ref<{ focus: () => void; blur: () => void } | null>(null)
let pendingSheetFocus = false

const sheetOpen = computed(() => sheetKind.value != null)

const sheetConfig = computed(() => (sheetKind.value ? SHEET_CONFIG[sheetKind.value] : null))

const sheetConfirmBadge = computed(() => {
  if (sheetKind.value !== 'key') return null
  return formatKeyDisplay(activeKey.value || 'C')
})

function focusSheetField() {
  if (sheetKind.value) sheetFields.get(sheetKind.value)?.focus({ preventScroll: true })
}

function openExtra(kind: SongExtraKind) {
  // Сразу в жесте клика (до hide popover / Transition) — иначе iOS глотает autofocus.
  const focusField = Boolean(SHEET_CONFIG[kind].focus)
  if (focusField) focusProxy.value?.focus()
  pendingSheetFocus = focusField
  sheetKind.value = kind
  const { lyrics, youtubeUrl, bpm } = props.modelValue
  if (kind === 'lyrics') sheetDraft.value = lyrics ?? ''
  else if (kind === 'youtube') sheetDraft.value = youtubeUrl ?? ''
  else if (kind === 'bpm') sheetDraft.value = bpm != null ? String(bpm) : ''
  else sheetDraft.value = ''
}

function onSheetAfterEnter() {
  if (!pendingSheetFocus) return
  pendingSheetFocus = false
  void nextTick(() => {
    focusSheetField()
    // Повтор после раскладки / iOS settle
    window.setTimeout(() => focusSheetField(), 40)
  })
}

function closeSheet() {
  pendingSheetFocus = false
  for (const field of sheetFields.values()) field.blur()
  focusProxy.value?.blur()
  sheetKind.value = null
  sheetDraft.value = ''
}

function parseBpmDraft(raw: string): number | null {
  const value = raw.trim()
  if (!value) return null
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return null
  return Math.max(30, Math.min(300, n))
}

function onBpmDraftInput(event: Event) {
  const el = event.target as HTMLInputElement
  const next = el.value.replace(/\D/g, '').slice(0, 3)
  sheetDraft.value = next
  if (el.value !== next) el.value = next
}

function confirmSheet() {
  if (!sheetKind.value) return
  const kind = sheetKind.value
  const value = sheetDraft.value.trim()
  if (kind === 'lyrics') {
    if (!value) {
      update({
        lyrics: null,
        lyricsDoc: null,
      })
    } else {
      const lyricsDoc = parsePlainLyrics(
        value,
        props.modelValue.chordChart ?? null,
        props.modelValue.lyricsDoc ?? null,
      )
      update({
        lyrics: lyricsDoc ? serializeLyricsDoc(lyricsDoc) : value,
        lyricsDoc,
      })
      contentMode.value = 'lyrics'
    }
  } else if (kind === 'youtube') {
    patch('youtubeUrl', value || null)
  } else if (kind === 'bpm') {
    patch('bpm', parseBpmDraft(value))
  } else if ((kind === 'types' || kind === 'themes') && value) {
    addCustomTag(kind)
    return
  } else if (kind === 'meter' && normalizeTimeSignature(sheetDraft.value)) {
    addCustomMeter()
    return
  }
  closeSheet()
}

/**
 * KeepAlive оставляет Teleport в .app-shell после ухода со страницы —
 * снимаем shell-UI при deactivate. CTA только на маршрутах формы.
 */
const route = useRoute()
const shellUiActive = usePageActive()

const shellVisible = computed(() =>
  shellUiActive.value
  && (route.path === '/songs/new' || /^\/songs\/[^/]+\/edit\/?$/.test(route.path)),
)

onDeactivated(closeSheet)
onBeforeUnmount(closeSheet)

const extrasMenuOpen = ref(false)
</script>

<template>
  <form
    class="song-form"
    @submit.prevent="submit"
  >
    <AppHeaderTrailing>
      <button
        key="extras"
        type="button"
        class="app-header-action"
        :aria-label="t('songs.ariaExtras')"
        aria-haspopup="menu"
        @click="extrasMenuOpen = !extrasMenuOpen"
      >
        <AppIcon :name="icons.extras" />
      </button>
    </AppHeaderTrailing>

    <SongExtrasMenu v-model:open="extrasMenuOpen" @pick="openExtra" />

    <div class="song-form__head">
      <label class="song-form__field song-form__field--title">
        <span>{{ t('song.fieldTitle') }}</span>
        <InputText
          :model-value="modelValue.title"
          class="w-full"
          :placeholder="t('song.titlePlaceholder')"
          @update:model-value="patch('title', String($event ?? ''))"
        />
      </label>
      <div class="song-form__field song-form__field--key">
        <span>{{ t('song.fieldKey') }}</span>
        <button
          type="button"
          class="song-form__key-btn"
          :aria-label="t('song.fieldKey')"
          :aria-expanded="sheetKind === 'key'"
          @click="openExtra('key')"
        >
          {{ formatKeyDisplay(activeKey) }}
        </button>
      </div>
    </div>

    <div v-if="bpmSummary || meterSummary || plainMode" class="app-fact-row" role="group">
      <button
        v-if="bpmSummary"
        type="button"
        class="app-fact app-fact--bpm"
        @click="openExtra('bpm')"
      >
        {{ bpmSummary }}
      </button>
      <button
        v-if="meterSummary"
        type="button"
        class="app-fact app-fact--meter"
        @click="openExtra('meter')"
      >
        {{ meterSummary }}
      </button>
      <span v-if="plainMode" :id="importSlotId" class="song-form__import-slot" />
    </div>

    <div
      v-if="libraryTags.length"
      class="song-form__library app-chip-row"
      role="group"
      :aria-label="t('songs.ariaExtras')"
    >
      <button
        v-for="item in libraryTags"
        :key="`${item.kind}:${item.tag}`"
        type="button"
        class="song-form__library-chip"
        :class="`app-tone--${item.tone}`"
        @click="openExtra(item.kind)"
      >
        {{ item.label }}
      </button>
    </div>

    <PlainChordSheetEditor
      v-if="plainMode"
      :model-value="plainSheet"
      :import-to="`#${importSlotId}`"
      @update:model-value="onPlainSheetUpdate"
      @imported="onPlainSheetImport"
    />

    <AppSegmentedControl
      v-if="!plainMode && hasLyricsContent"
      class="song-form__modes"
      :model-value="contentMode"
      :options="contentModeOptions"
      :aria-label="t('song.viewModeAria')"
      @update:model-value="setContentMode"
    />

    <div
      v-if="!plainMode"
      v-show="!hasLyricsContent || contentMode === 'chart'"
      class="song-form__field song-form__field--chart"
    >
      <ChordChartEditor
        :model-value="modelValue.chordChart ?? null"
        :legacy-chords="modelValue.chords"
        :lyrics-doc="modelValue.lyricsDoc ?? null"
        :title="t('song.fieldChords')"
        :time-signature="modelValue.timeSignature ?? null"
        :song-key="modelValue.key"
        @update:model-value="patch('chordChart', $event)"
      />
    </div>

    <div
      v-if="!plainMode && hasLyricsContent && contentMode === 'lyrics' && lyricsDocForEditor"
      class="song-form__field song-form__field--lyrics"
    >
      <LyricsDocEditor
        :model-value="lyricsDocForEditor"
        :chart="modelValue.chordChart ?? null"
        :title="t('song.extraLyrics')"
        @update:model-value="onLyricsDocUpdate"
        @edit-plain="openExtra('lyrics')"
      />
    </div>

    <AppFocusProxy ref="focusProxy" />

    <Teleport v-if="shellVisible && !sheetOpen" to=".app-shell">
      <div class="song-form-cta">
        <div
          class="song-form-cta__inner"
          :class="{
            'song-form-cta__inner--with-secondary': Boolean($slots.secondary),
            'song-form-cta__inner--dirty': showSave && Boolean($slots.secondary),
          }"
        >
          <div v-if="$slots.secondary" class="song-form-cta__secondary">
            <slot name="secondary" />
          </div>
          <div
            v-if="showSave || $slots.secondary"
            class="song-form-cta__save"
            :class="{ 'song-form-cta__save--on': showSave }"
            :inert="!showSave"
          >
            <div class="song-form-cta__save-clip">
              <Button
                type="button"
                class="w-full"
                :label="submitLabel ?? t('common.save')"
                :disabled="!canSave"
                :loading="busy"
                :tabindex="showSave ? 0 : -1"
                @click="submit"
              >
                <template #icon>
                  <AppIcon :name="icons.save" size="1.15rem" />
                </template>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <AppTopSheet
      :open="shellVisible && sheetOpen"
      :expanded="Boolean(sheetConfig?.expanded)"
      :confirm-label="sheetConfig ? t(sheetConfig.confirm) : null"
      :confirm-badge="sheetConfirmBadge"
      :aria-label="sheetConfig ? t(sheetConfig.aria) : ''"
      @dismiss="confirmSheet"
      @confirm="confirmSheet"
      @after-enter="onSheetAfterEnter"
    >
      <!-- v-show: оба смонтированы — handoff фокуса после after-enter надёжнее -->
      <p
        v-show="sheetKind === 'lyrics'"
        id="song-form-lyrics-hint"
        class="song-form__lyrics-hint"
      >
        {{ t('song.lyricsHint') }}
      </p>
      <textarea
        v-show="sheetKind === 'lyrics'"
        :ref="sheetFieldRefs.lyrics"
        v-model="sheetDraft"
        class="app-top-sheet__field app-top-sheet__field--area"
        rows="8"
        :placeholder="t('song.lyricsPlaceholder')"
        aria-describedby="song-form-lyrics-hint"
        enterkeyhint="enter"
        @keydown.meta.enter.prevent="confirmSheet"
        @keydown.ctrl.enter.prevent="confirmSheet"
      />
      <input
        v-show="sheetKind === 'youtube'"
        :ref="sheetFieldRefs.youtube"
        v-model="sheetDraft"
        class="app-top-sheet__field"
        type="url"
        inputmode="url"
        :placeholder="t('song.youtubePlaceholder')"
        enterkeyhint="done"
        autocomplete="off"
        @keydown.enter.prevent="confirmSheet"
      >
      <form
        v-show="sheetKind === 'bpm'"
        class="app-top-sheet__form"
        action="."
        @submit.prevent="confirmSheet"
      >
        <input
          :ref="sheetFieldRefs.bpm"
          :value="sheetDraft"
          class="app-top-sheet__field app-top-sheet__field--bpm"
          type="text"
          inputmode="decimal"
          enterkeyhint="done"
          :placeholder="t('song.bpmPlaceholder')"
          autocomplete="off"
          @input="onBpmDraftInput"
        >
      </form>
      <div
        v-for="(group, kind) in TAG_GROUPS"
        v-show="sheetKind === kind"
        :key="kind"
        class="app-top-sheet__choices"
      >
        <div class="song-form__chips">
          <button
            v-for="tag in tagOptions(kind)"
            :key="tag"
            type="button"
            class="song-form__chip"
            :class="{ 'song-form__chip--on': selectedTags(kind).includes(tag) }"
            :aria-pressed="selectedTags(kind).includes(tag)"
            @click="toggleTag(kind, tag)"
          >
            {{ group.label(tag) }}
          </button>
        </div>
        <input
          :ref="sheetFieldRefs[kind]"
          v-model="sheetDraft"
          class="app-top-sheet__field"
          type="text"
          :maxlength="SONG_TAG_MAX"
          :placeholder="t(group.placeholder)"
          enterkeyhint="done"
          autocomplete="off"
          @keydown.enter.prevent="addCustomTag(kind)"
        >
      </div>
      <div v-show="sheetKind === 'meter'" class="app-top-sheet__choices">
        <div class="song-form__chips">
          <button
            v-for="meter in meterOptions"
            :key="meter"
            type="button"
            class="song-form__chip"
            :class="{ 'song-form__chip--on': modelValue.timeSignature === meter }"
            :aria-pressed="modelValue.timeSignature === meter"
            @click="selectMeter(meter)"
          >
            {{ meter }}
          </button>
        </div>
        <input
          :ref="sheetFieldRefs.meter"
          :value="meterDraft"
          class="app-top-sheet__field"
          type="text"
          inputmode="decimal"
          maxlength="5"
          :placeholder="t('song.meterPlaceholder')"
          enterkeyhint="done"
          autocomplete="off"
          @input="onMeterDraftInput"
          @keydown="onMeterKeydown"
        >
      </div>
      <div v-show="sheetKind === 'key'" class="app-top-sheet__choices song-form__key-sheet">
        <SongKeyPicker :model-value="activeKey" @update:model-value="onKeyChange" />
      </div>
    </AppTopSheet>
  </form>
</template>

<style scoped>
.song-form__import-slot {
  display: flex;
  margin-left: auto;
}

.song-form__lyrics-hint {
  margin: 0;
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
  line-height: 1.35;
}

.song-form {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  /* Место под fixed CTA над таббаром — без лишнего spacer-div */
  padding-bottom: calc(3.25rem + var(--app-space-5));
}

.song-form__head {
  display: flex;
  align-items: end;
  gap: var(--app-space-2);
}

.song-form__field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  font-size: var(--app-text-xs);
  font-weight: 650;
  color: var(--app-section-header);
}

.song-form__field--title {
  flex: 1;
  min-width: 0;
}

.song-form__field--key {
  flex: 0 0 auto;
}

.song-form__key-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 4.75rem;
  min-height: 2.875rem;
  padding: 0 0.85rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-surface);
  color: var(--app-ink);
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.2;
  cursor: pointer;
  transition:
    border-color var(--app-duration) var(--app-ease),
    background-color var(--app-duration) var(--app-ease);
}

.song-form__key-btn:hover {
  border-color: var(--app-border-strong);
}

.song-form__key-btn:active {
  background: var(--app-press);
}

.song-form__field--chart,
.song-form__field--lyrics {
  gap: var(--app-space-2);
}

.song-form__modes {
  margin: 0.05rem 0 0.15rem;
}

.app-fact-row .app-fact {
  cursor: pointer;
}

.app-fact-row .app-fact:active {
  filter: brightness(0.96);
}

.song-form__library {
  margin-inline: calc(-1 * var(--app-page-inline));
  padding-inline: var(--app-page-inline);
}

.song-form__library-chip {
  flex-shrink: 0;
  max-width: 11.5rem;
  min-height: 2rem;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: color-mix(in srgb, var(--chip-tone) 16%, transparent);
  color: var(--chip-tone);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  line-height: 1.2;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}

:global(html.app-dark) .song-form__library-chip {
  background: color-mix(in srgb, var(--chip-tone) 20%, transparent);
}

.song-form__chips {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(6.75rem, 1fr));
  gap: 0.5rem;
  width: 100%;
}

.song-form__chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 2.75rem;
  padding: 0.55rem 0.75rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-ink);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  text-align: center;
  cursor: pointer;
  outline: 1.5px solid transparent;
  outline-offset: var(--app-hover-outline-gap);
  transition:
    background-color var(--app-duration) var(--app-ease),
    border-color var(--app-duration) var(--app-ease),
    outline-color var(--app-duration) var(--app-ease),
    color var(--app-duration) var(--app-ease);
}

.song-form__key-sheet {
  gap: var(--app-space-3);
}

@media (hover: hover) and (pointer: fine) {
  .song-form__chip:hover:not(.song-form__chip--on) {
    background: var(--app-hover);
    outline-color: var(--app-hover-outline);
  }

  .song-form__chip--on:hover {
    outline-color: color-mix(in srgb, var(--app-accent) 45%, transparent);
  }

  :deep(.app-top-sheet__body) .song-form__chip:hover:not(.song-form__chip--on) {
    background: color-mix(in srgb, var(--app-ink) 8%, var(--app-bg));
  }
}

.song-form__chip--on {
  border-color: transparent;
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

:deep(.app-top-sheet__body) .song-form__chip {
  background: var(--app-bg);
}

:deep(.app-top-sheet__body) .song-form__chip--on {
  background: var(--app-accent);
}

/* Над таббаром; при chord-kb — сразу над клавиатурой */
.song-form-cta {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(
    var(--app-tabbar-clearance, 3.75rem) +
      max(var(--app-keyboard-inset, 0px), var(--chart-kb-inset, 0px))
  );
  z-index: 41;
  padding: var(--app-space-2)
    calc(var(--app-safe-right) + var(--app-page-inline))
    var(--app-space-3)
    calc(var(--app-safe-left) + var(--app-page-inline));
  background: linear-gradient(
    to top,
    var(--app-bg) 70%,
    color-mix(in srgb, var(--app-bg) 0%, transparent)
  );
  pointer-events: none;
}

.song-form-cta__inner {
  max-width: var(--app-page-max);
  margin-inline: auto;
  pointer-events: auto;
}

.song-form-cta__inner:not(.song-form-cta__inner--with-secondary) {
  display: block;
}

.song-form-cta__inner--with-secondary {
  display: grid;
  align-items: stretch;
  grid-template-columns: minmax(0, 1fr) 0fr;
  transition: grid-template-columns 300ms var(--app-ease);
}

.song-form-cta__inner--with-secondary.song-form-cta__inner--dirty {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
}

.song-form-cta__secondary {
  display: flex;
  align-items: stretch;
  min-width: 0;
}

.song-form-cta__save {
  min-width: 0;
  opacity: 0;
  pointer-events: none;
  transition: opacity 220ms var(--app-ease);
}

.song-form-cta__save--on {
  opacity: 1;
  pointer-events: auto;
}

.song-form-cta__save-clip {
  overflow: hidden;
  min-width: 0;
  padding-left: 0;
  transition: padding-left 300ms var(--app-ease);
}

.song-form-cta__inner--dirty .song-form-cta__save-clip {
  padding-left: var(--app-space-2);
}

.song-form-cta__inner:not(.song-form-cta__inner--with-secondary) .song-form-cta__save-clip {
  padding-left: 0;
}

.song-form-cta :deep(.p-button) {
  display: flex;
  width: 100%;
  min-height: 2.875rem;
  gap: 0.4rem;
}
</style>
