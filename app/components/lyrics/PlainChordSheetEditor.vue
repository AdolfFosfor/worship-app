<script setup lang="ts">
import type { SiteImportResult } from '~~/shared/songs/siteImport'
import { icons } from '~/utils/icons'
import {
  importedPlainSheetKey,
  normalizePlainSheet,
  parsePlainSheet,
  prepareImportedPlainSheet,
  stripHolyChordsWrapper,
} from '~/utils/music/plainChordSheet'

export type PlainSheetImportMeta = {
  title: string | null
  artist: string | null
  key: string | null
}

const props = defineProps<{
  modelValue: string
  /** Селектор места для кнопки импорта */
  importTo?: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  imported: [value: string, meta?: PlainSheetImportMeta]
}>()

const { t } = useAppLocale()
const toast = useToast()
const haptics = useHaptics()
const { requireConfirm } = useAppConfirm()

const fileInput = ref<HTMLInputElement | null>(null)
const importing = ref(false)
const importOpen = ref(false)

const route = useRoute()
watch(() => route.path, () => {
  importOpen.value = false
})
onDeactivated(() => {
  importOpen.value = false
})

const lines = computed(() => parsePlainSheet(props.modelValue))

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
}

function onPaste(event: ClipboardEvent) {
  const raw = event.clipboardData?.getData('text/plain') ?? ''
  const stripped = raw ? stripHolyChordsWrapper(raw) : null
  if (!stripped) return
  event.preventDefault()

  const el = event.target as HTMLTextAreaElement
  const value = el.value
  const before = value.slice(0, el.selectionStart)
  const after = value.slice(el.selectionEnd)
  const text = prepareImportedPlainSheet(stripped)
  if (!before.trim() && !after.trim()) {
    applyImport(text)
    return
  }
  emit('update:modelValue', before + text + after)
  const caret = before.length + text.length
  void nextTick(() => el.setSelectionRange(caret, caret))
}

function pickPdf() {
  if (importing.value) return
  fileInput.value?.click()
}

function applyImport(text: string, meta?: PlainSheetImportMeta) {
  emit('imported', text, meta)
  toast.add({ severity: 'success', summary: t('lyrics.importSuccess'), life: 2000 })
  haptics.success()
}

function requestImport(text: string, meta?: PlainSheetImportMeta) {
  if (!props.modelValue.trim()) {
    applyImport(text, meta)
    return
  }
  requireConfirm({
    title: t('song.plainSheetReplaceTitle'),
    message: t('song.plainSheetReplaceMessage'),
    acceptLabel: t('lyrics.importConfirm'),
    accept: () => applyImport(text, meta),
  })
}

function onSiteImport(result: SiteImportResult) {
  const text = prepareImportedPlainSheet(result.sheet)
  if (!text) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: t('song.importSiteEmpty'),
      life: 4000,
    })
    return
  }
  requestImport(text, {
    title: result.title,
    artist: result.artist,
    key: importedPlainSheetKey(text, result.key),
  })
}

function onPasteImport(raw: string) {
  const source = stripHolyChordsWrapper(raw) ?? normalizePlainSheet(raw) ?? ''
  const text = prepareImportedPlainSheet(source)
  if (text) requestImport(text)
}

const textarea = ref<HTMLTextAreaElement | null>(null)

function onPasteUnavailable() {
  textarea.value?.focus({ preventScroll: true })
  toast.add({
    severity: 'warn',
    summary: t('song.importPasteUnavailable'),
    detail: t('song.importPasteFallback'),
    life: 4000,
  })
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''
  if (!file) return

  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: t('lyrics.importFailed'),
      life: 4000,
    })
    return
  }

  importing.value = true
  try {
    const { importPdfPlainSheet } = await import('~/utils/music/import/importPdfPlainSheet')
    requestImport(await importPdfPlainSheet(file))
  } catch (e) {
    const code = e instanceof Error ? e.message : ''
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: code === 'PDF_EMPTY' ? t('lyrics.importEmpty') : t('lyrics.importFailed'),
      life: 4000,
    })
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <div class="plain-editor">
    <input
      ref="fileInput"
      class="plain-editor__file"
      type="file"
      accept="application/pdf,.pdf"
      tabindex="-1"
      aria-hidden="true"
      @change="onFileChange"
    >
    <Teleport :to="importTo || 'body'" :disabled="!importTo" defer>
      <button
        type="button"
        class="app-fact plain-editor__import app-ring-hover"
        :disabled="importing"
        aria-haspopup="dialog"
        :aria-expanded="importOpen"
        @click="importOpen = true"
      >
        <AppIcon :name="icons.documentText" size="0.9rem" />
        {{ importing ? t('song.plainSheetImporting') : t('song.importSong') }}
      </button>
    </Teleport>

    <PlainSheetImportSheet
      v-model:open="importOpen"
      @pdf="pickPdf"
      @site="onSiteImport"
      @paste="onPasteImport"
      @paste-unavailable="onPasteUnavailable"
    />

    <div class="plain-editor__box">
      <pre class="plain-editor__layer plain-editor__backdrop" aria-hidden="true"><template v-for="(line, index) in lines" :key="index"><span v-for="(segment, sIndex) in line.segments" :key="sIndex" :class="{ 'plain-editor__chord': segment.chord }">{{ segment.text }}</span>{{ '\n' }}</template></pre>
      <textarea
        ref="textarea"
        class="plain-editor__layer plain-editor__input"
        :aria-label="t('song.viewLyricsChords')"
        :value="modelValue"
        :placeholder="t('song.plainSheetPlaceholder')"
        spellcheck="false"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="off"
        enterkeyhint="enter"
        @input="onInput"
        @paste="onPaste"
      />
    </div>
  </div>
</template>

<style scoped>
.plain-editor {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.plain-editor__file {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.plain-editor__import {
  gap: 0.35rem;
  flex-shrink: 0;
  background: color-mix(in srgb, var(--app-accent-text) 14%, transparent);
  color: var(--app-accent-text);
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.plain-editor__import:active {
  background: color-mix(in srgb, var(--app-accent-text) 22%, transparent);
}

.plain-editor__import:disabled {
  opacity: 0.55;
  cursor: wait;
}

.plain-editor__box {
  position: relative;
  display: grid;
  min-height: 16rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-surface);
  transition:
    border-color var(--app-duration) var(--app-ease),
    box-shadow var(--app-duration) var(--app-ease);
}

.plain-editor__box:focus-within {
  border-color: color-mix(in srgb, var(--app-accent) 55%, var(--app-border));
  box-shadow: var(--app-focus-ring);
}

.plain-editor__layer {
  grid-area: 1 / 1;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: var(--app-space-3);
  border: 0;
  font-family:
    ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 16px;
  font-weight: 400;
  line-height: 1.5;
  letter-spacing: 0;
  tab-size: 4;
  white-space: pre-wrap;
  overflow-wrap: break-word;
  word-break: normal;
}

.plain-editor__backdrop {
  color: var(--app-ink);
  pointer-events: none;
}

.plain-editor__chord {
  color: var(--app-accent-text);
}

.plain-editor__input {
  position: relative;
  height: 100%;
  resize: none;
  overflow: hidden;
  outline: none;
  background: transparent;
  color: transparent;
  caret-color: var(--app-ink);
  -webkit-text-fill-color: transparent;
}

.plain-editor__input::placeholder {
  color: var(--app-muted);
  -webkit-text-fill-color: var(--app-muted);
}

.plain-editor__input::selection {
  background: color-mix(in srgb, var(--app-accent) 28%, transparent);
}
</style>
