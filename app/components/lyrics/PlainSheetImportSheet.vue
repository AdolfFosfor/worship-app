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
}>()

const { t } = useAppLocale()
const auth = useAuthStore()

const step = ref<'choose' | 'site'>('choose')
const url = ref('')
const error = ref<string | null>(null)
const loading = ref(false)
const urlInput = ref<HTMLInputElement | null>(null)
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

function errorText(code: SiteImportErrorCode): string {
  return t(ERROR_KEYS[code], { sites })
}

function reset() {
  requestId++
  loading.value = false
  error.value = null
  urlInput.value?.blur()
}

watch(open, (isOpen) => {
  if (isOpen) {
    step.value = 'choose'
    url.value = ''
    error.value = null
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

function errorCode(err: unknown): SiteImportErrorCode {
  const code = (err as { data?: { data?: { code?: string } } })?.data?.data?.code
  return code && code in ERROR_KEYS ? (code as SiteImportErrorCode) : 'fetch_failed'
}

async function submit() {
  if (loading.value || !url.value.trim()) return
  const target = resolveSiteImportTarget(url.value)
  if (!target.ok) {
    error.value = errorText(target.code)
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
</script>

<template>
  <AppTopSheet
    v-model:open="open"
    :title="step === 'site' ? t('song.importSite') : t('song.importSong')"
    :confirm-label="step === 'site'
      ? (loading ? t('song.plainSheetImporting') : t('lyrics.importConfirm'))
      : null"
    :confirm-disabled="loading || !url.trim()"
    @confirm="submit"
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
          <span class="import-sheet__sub">{{ sites }}</span>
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
      <p v-else class="import-sheet__hint">{{ t('song.importSiteHint', { sites }) }}</p>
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
  font-size: var(--app-text-xs);
  line-height: 1.3;
  color: var(--app-muted);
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
