<script setup lang="ts">
import {
  SITE_IMPORT_SOURCES,
  resolveSiteImportTarget,
  type SiteImportErrorCode,
  type SiteImportResult,
} from '~~/shared/songs/siteImport'
import { icons } from '~/utils/icons'
import { getSupabaseBrowserClient } from '~/utils/supabase/client'

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  pdf: []
  site: [result: SiteImportResult]
  paste: [text: string]
}>()

const { t } = useAppLocale()
const auth = useAuthStore()

const step = ref<'choose' | 'site' | 'holychords'>('choose')
const url = ref('')
const error = ref<string | null>(null)
const loading = ref(false)
const urlInput = ref<HTMLInputElement | null>(null)
const pasteFallback = ref(false)
const pasteDraft = ref('')
const pasteInput = ref<HTMLTextAreaElement | null>(null)
let requestId = 0

const sites = SITE_IMPORT_SOURCES.map((source) => source.name).join(', ')

const ERROR_KEYS: Record<SiteImportErrorCode, string> = {
  invalid_url: 'song.importSiteInvalidUrl',
  unsupported_site: 'song.importSiteUnsupported',
  holychords: 'song.importSiteHolychords',
  not_song: 'song.importSiteNotSong',
  fetch_failed: 'song.importSiteFailed',
  empty: 'song.importSiteEmpty',
}

const title = computed(() => {
  if (step.value === 'site') return t('song.importSite')
  if (step.value === 'holychords') return t('song.importHolychords')
  return t('song.importSong')
})

const confirmLabel = computed(() => {
  if (step.value === 'site') {
    return loading.value ? t('song.plainSheetImporting') : t('lyrics.importConfirm')
  }
  if (step.value === 'holychords') {
    return pasteFallback.value ? t('lyrics.importConfirm') : t('song.importPasteClipboard')
  }
  return null
})

const confirmDisabled = computed(() => {
  if (step.value === 'holychords') return pasteFallback.value && !pasteDraft.value.trim()
  return loading.value || !url.value.trim()
})

function errorText(code: SiteImportErrorCode): string {
  return t(ERROR_KEYS[code], { sites })
}

function reset() {
  requestId++
  loading.value = false
  error.value = null
  urlInput.value?.blur()
  pasteInput.value?.blur()
}

watch(open, (isOpen) => {
  if (isOpen) {
    step.value = 'choose'
    url.value = ''
    error.value = null
    pasteFallback.value = false
    pasteDraft.value = ''
  } else {
    reset()
  }
})

watch(url, () => {
  error.value = null
})

onBeforeUnmount(reset)

function pickPdf() {
  // Файловый диалог нужно открыть прямо в жесте клика
  emit('pdf')
  open.value = false
}

function pickSite() {
  step.value = 'site'
  // Поле уже в DOM: фокус прямо в жесте клика, иначе iOS не покажет клавиатуру
  const input = urlInput.value
  if (!input) return
  input.style.display = ''
  input.focus({ preventScroll: true })
}

function pickHolychords() {
  urlInput.value?.blur()
  error.value = null
  step.value = 'holychords'
}

function finishPaste(text: string) {
  open.value = false
  emit('paste', text)
}

async function pasteFromClipboard() {
  if (pasteFallback.value) {
    if (pasteDraft.value.trim()) finishPaste(pasteDraft.value)
    return
  }
  const id = ++requestId
  let text = ''
  try {
    text = (await navigator.clipboard?.readText()) ?? ''
  } catch {
    // WebView может запретить чтение буфера
  }
  if (id !== requestId) return
  if (text.trim()) {
    finishPaste(text)
    return
  }
  pasteFallback.value = true
  void nextTick(() => pasteInput.value?.focus({ preventScroll: true }))
}

function onManualPaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text/plain') ?? ''
  if (!text.trim() || pasteDraft.value.trim()) return
  event.preventDefault()
  finishPaste(text)
}

function errorCode(err: unknown): SiteImportErrorCode {
  const code = (err as { data?: { data?: { code?: string } } })?.data?.data?.code
  return code && code in ERROR_KEYS ? (code as SiteImportErrorCode) : 'fetch_failed'
}

async function submit() {
  if (loading.value || !url.value.trim()) return
  const target = resolveSiteImportTarget(url.value)
  if (!target.ok) {
    if (target.code === 'holychords') pickHolychords()
    else error.value = errorText(target.code)
    return
  }

  const id = ++requestId
  loading.value = true
  error.value = null
  try {
    const { data } = await getSupabaseBrowserClient().auth.getSession()
    const token = data.session?.access_token || auth.session?.access_token || ''
    const result = await $fetch<SiteImportResult>('/api/songs/import-url', {
      method: 'POST',
      body: { url: target.url },
      headers: { Authorization: `Bearer ${token}` },
    })
    if (id !== requestId) return
    open.value = false
    emit('site', result)
  } catch (err) {
    if (id !== requestId) return
    error.value = errorText(errorCode(err))
  } finally {
    if (id === requestId) loading.value = false
  }
}

function onConfirm() {
  if (step.value === 'holychords') void pasteFromClipboard()
  else void submit()
}
</script>

<template>
  <AppTopSheet
    v-model:open="open"
    :title="title"
    :expanded="step === 'holychords'"
    :confirm-label="confirmLabel"
    :confirm-disabled="confirmDisabled"
    @confirm="onConfirm"
  >
    <div v-if="step === 'choose'" class="import-sheet__list" role="menu" :aria-label="t('song.importSong')">
      <button type="button" class="import-sheet__item" role="menuitem" @click="pickPdf">
        <span class="import-sheet__icon" aria-hidden="true">
          <AppIcon :name="icons.documentText" :size="18" />
        </span>
        <span class="import-sheet__text">
          <span class="import-sheet__label">{{ t('lyrics.importPdf') }}</span>
        </span>
        <AppIcon class="import-sheet__chevron" :name="icons.chevronRight" :size="18" />
      </button>
      <button type="button" class="import-sheet__item" role="menuitem" @click="pickSite">
        <span class="import-sheet__icon" aria-hidden="true">
          <AppIcon :name="icons.link" :size="18" />
        </span>
        <span class="import-sheet__text">
          <span class="import-sheet__label">{{ t('song.importSite') }}</span>
          <span class="import-sheet__sub">{{ t('song.importSiteSub') }}</span>
        </span>
        <AppIcon class="import-sheet__chevron" :name="icons.chevronRight" :size="18" />
      </button>
      <button type="button" class="import-sheet__item" role="menuitem" @click="pickHolychords">
        <span class="import-sheet__icon" aria-hidden="true">
          <AppIcon :name="icons.noteClipboard" :size="18" />
        </span>
        <span class="import-sheet__text">
          <span class="import-sheet__label">{{ t('song.importHolychords') }}</span>
          <span class="import-sheet__sub">{{ t('song.importHolychordsSub') }}</span>
        </span>
        <AppIcon class="import-sheet__chevron" :name="icons.chevronRight" :size="18" />
      </button>
    </div>

    <input
      v-show="step === 'site'"
      ref="urlInput"
      v-model="url"
      class="app-top-sheet__field"
      type="url"
      inputmode="url"
      enterkeyhint="go"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      :placeholder="t('song.importSitePlaceholder')"
      :aria-label="t('song.importSitePlaceholder')"
      :aria-invalid="Boolean(error)"
      :readonly="loading"
      @keydown.enter.prevent="submit"
    >
    <template v-if="step === 'site'">
      <p v-if="error" class="import-sheet__hint import-sheet__hint--error" role="alert">{{ error }}</p>
      <div v-else class="import-sheet__sites">
        <p class="import-sheet__hint">{{ t('song.importSiteHint') }}</p>
        <ul class="import-sheet__chips">
          <li v-for="source in SITE_IMPORT_SOURCES" :key="source.id" class="import-sheet__chip">
            {{ source.name }}
          </li>
        </ul>
      </div>
    </template>

    <template v-if="step === 'holychords'">
      <p class="import-sheet__lead">{{ t('song.importHolychordsLead') }}</p>
      <ol class="import-sheet__steps">
        <li class="import-sheet__step">
          <span class="import-sheet__num" aria-hidden="true">1</span>
          <span class="import-sheet__step-text">
            {{ t('song.importHolychordsStep1') }}
            <a
              class="import-sheet__link"
              href="https://holychords.pro/"
              target="_blank"
              rel="noopener noreferrer"
            >holychords.pro</a>
          </span>
        </li>
        <li class="import-sheet__step">
          <span class="import-sheet__num" aria-hidden="true">2</span>
          <span class="import-sheet__step-text">{{ t('song.importHolychordsStep2') }}</span>
        </li>
        <li class="import-sheet__step">
          <span class="import-sheet__num" aria-hidden="true">3</span>
          <span class="import-sheet__step-text">{{ t('song.importHolychordsStep3') }}</span>
        </li>
      </ol>
      <template v-if="pasteFallback">
        <p class="import-sheet__hint">{{ t('song.importPasteFallback') }}</p>
        <textarea
          ref="pasteInput"
          v-model="pasteDraft"
          class="app-top-sheet__field import-sheet__paste"
          rows="4"
          spellcheck="false"
          :placeholder="t('song.importPastePlaceholder')"
          :aria-label="t('song.importPastePlaceholder')"
          @paste="onManualPaste"
        />
      </template>
    </template>
  </AppTopSheet>
</template>

<style scoped>
.import-sheet__list {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
}

.import-sheet__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.65rem;
  min-width: 0;
  min-height: 3.15rem;
  margin: 0;
  padding: 0.7rem 0.8rem;
  border: 0;
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background-color 0.14s ease;
}

.import-sheet__item + .import-sheet__item::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0.8rem;
  right: 0.8rem;
  height: var(--app-hairline, 1px);
  background: var(--app-border);
  pointer-events: none;
}

.import-sheet__item:hover,
.import-sheet__item:active {
  background: color-mix(in srgb, var(--app-accent-text) 10%, transparent);
}

.import-sheet__icon {
  display: inline-flex;
  width: 1.9rem;
  height: 1.9rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--app-accent-text) 16%, var(--app-surface));
  color: var(--app-accent-text);
}

.import-sheet__text {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
  flex: 1;
}

.import-sheet__label {
  font-size: var(--app-text-md);
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.2;
  color: var(--app-ink);
}

.import-sheet__sub {
  overflow: hidden;
  font-size: var(--app-text-xs);
  line-height: 1.3;
  color: var(--app-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-sheet__sites {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.import-sheet__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.import-sheet__chip {
  padding: 0.2rem 0.55rem;
  border-radius: var(--app-radius-sm);
  background: var(--app-hover);
  color: var(--app-ink);
  font-size: var(--app-text-xs);
  font-weight: 600;
  line-height: 1.3;
}

.import-sheet__lead {
  margin: 0;
  font-size: var(--app-text-sm);
  line-height: 1.4;
  color: var(--app-muted);
}

.import-sheet__steps {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-lg);
  background: var(--app-bg);
  list-style: none;
}

.import-sheet__step {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 0.7rem 0.8rem;
}

.import-sheet__step + .import-sheet__step::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0.8rem;
  right: 0.8rem;
  height: var(--app-hairline, 1px);
  background: var(--app-border);
}

.import-sheet__num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.6rem;
  height: 1.6rem;
  flex-shrink: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--app-accent-text) 16%, var(--app-surface));
  color: var(--app-accent-text);
  font-size: var(--app-text-xs);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.import-sheet__step-text {
  min-width: 0;
  flex: 1;
  font-size: var(--app-text-sm);
  font-weight: 550;
  line-height: 1.35;
  color: var(--app-ink);
}

.import-sheet__link {
  color: var(--app-accent-text);
  font-weight: 650;
  text-decoration: none;
  white-space: nowrap;
}

.import-sheet__paste {
  flex-shrink: 0;
  resize: none;
}

.import-sheet__chevron {
  flex-shrink: 0;
  color: var(--app-muted);
}

.import-sheet__hint {
  margin: 0;
  font-size: var(--app-text-xs);
  font-weight: 550;
  color: var(--app-muted);
  line-height: 1.35;
}

.import-sheet__hint--error {
  color: var(--app-destructive);
}
</style>
