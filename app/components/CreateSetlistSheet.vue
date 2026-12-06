<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import { canonicalizeSessionTitle } from '~~/shared/i18n/messages'
import { localDayKey } from '~/utils/dates'
import { icons } from '~/utils/icons'

const open = defineModel<boolean>('open', { default: false })

const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { createSetlist } = useSetlists()
const toast = useToast()

const title = ref('')
const serviceDate = ref<Date>(new Date())
const busy = ref(false)

/** Держит soft KB в цепочке user-gesture до after-enter реального поля. */
const focusProxy = ref<HTMLInputElement | null>(null)
const titleInput = ref<ComponentPublicInstance | HTMLElement | null>(null)
const pendingFocus = ref(false)

function titleEl(): HTMLInputElement | null {
  const r = titleInput.value
  if (!r) return null
  if (r instanceof HTMLInputElement) return r
  const root = (r as ComponentPublicInstance).$el as HTMLElement | undefined
  if (root instanceof HTMLInputElement) return root
  return root?.querySelector?.('input') ?? null
}

function focusTitle() {
  const el = titleEl()
  if (!el) return
  el.focus({ preventScroll: true })
  el.select()
}

function resetForm() {
  title.value = t('setlists.defaultTitle')
  serviceDate.value = new Date()
  busy.value = false
}

/** Вызывать из клика — proxy-focus до монтирования sheet (iOS). */
function openSheet() {
  if (!workspace.canEditSetlists) return
  focusProxy.value?.focus({ preventScroll: true })
  pendingFocus.value = true
  resetForm()
  open.value = true
}

function close() {
  if (busy.value) return
  pendingFocus.value = false
  titleEl()?.blur()
  focusProxy.value?.blur()
  open.value = false
}

function onAfterEnter() {
  if (!pendingFocus.value) return
  pendingFocus.value = false
  void nextTick(() => {
    focusTitle()
    window.setTimeout(() => focusTitle(), 40)
  })
}

watch(open, (next) => {
  if (!next) {
    pendingFocus.value = false
    titleEl()?.blur()
    focusProxy.value?.blur()
    return
  }
  if (!workspace.canEditSetlists) {
    open.value = false
    return
  }
  // v-model без open() (?create=1) — без жеста, всё равно пробуем focus.
  if (!pendingFocus.value) {
    resetForm()
    pendingFocus.value = true
  }
})

async function save() {
  if (!title.value.trim() || !serviceDate.value || busy.value) return
  busy.value = true
  try {
    const setlist = await createSetlist({
      title: canonicalizeSessionTitle(title.value.trim()),
      serviceDate: localDayKey(serviceDate.value),
    })
    toast.add({ severity: 'success', summary: t('common.created'), life: 2000 })
    pendingFocus.value = false
    open.value = false
    await navigateTo(`/setlists/${setlist.id}`)
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: e instanceof Error ? e.message : t('setlists.createFailed'),
      life: 4000,
    })
  } finally {
    busy.value = false
  }
}

defineExpose({
  open: openSheet,
  close,
})
</script>

<template>
  <input
    ref="focusProxy"
    class="create-setlist-sheet__focus-proxy"
    type="text"
    tabindex="-1"
    aria-hidden="true"
    inputmode="text"
    autocomplete="off"
  >

  <AppTopSheet
    v-model:open="open"
    :title="t('setlists.newTitle')"
    :dismissable="!busy"
    @dismiss="close"
    @after-enter="onAfterEnter"
  >
    <form class="create-setlist-sheet__form" @submit.prevent="save">
      <label class="create-setlist-sheet__field">
        <span class="create-setlist-sheet__label">{{ t('setlists.fieldTitle') }}</span>
        <InputText
          ref="titleInput"
          v-model="title"
          class="w-full"
          autocomplete="off"
        />
      </label>

      <label class="create-setlist-sheet__field">
        <span class="create-setlist-sheet__label">{{ t('setlists.fieldDate') }}</span>
        <DatePicker
          v-model="serviceDate"
          date-format="dd.mm.yy"
          class="w-full"
          show-icon
          :manual-input="false"
          append-to=".app-shell"
          panel-class="create-setlist-datepicker"
        />
      </label>

      <button
        type="submit"
        class="create-setlist-sheet__submit"
        :disabled="busy || !title.trim() || !serviceDate"
      >
        <AppIcon v-if="!busy" :name="icons.add" size="1.15rem" />
        {{ busy ? t('common.saving') : t('common.create') }}
      </button>
    </form>
  </AppTopSheet>
</template>

<style>
.create-setlist-sheet__focus-proxy {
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

.create-setlist-sheet__form {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
}

.create-setlist-sheet__field {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.create-setlist-sheet__label {
  font-size: var(--app-text-xs);
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.create-setlist-sheet__submit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  width: 100%;
  min-height: 2.875rem;
  margin-top: var(--app-space-1);
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

.create-setlist-sheet__submit:disabled {
  opacity: 0.55;
  cursor: wait;
}

/*
  Панель DatePicker иначе оказывается под sheet или
  absolute уезжает за колонку shell — как у Popover.
*/
.app-shell > .p-datepicker-panel.create-setlist-datepicker,
.app-shell .p-datepicker-panel.create-setlist-datepicker {
  position: fixed !important;
  left: 50% !important;
  right: auto !important;
  inset-inline-start: 50% !important;
  inset-inline-end: auto !important;
  z-index: 1300 !important;
  width: min(
    calc(28rem - 2 * var(--app-page-inline)),
    calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
  ) !important;
  min-width: 0 !important;
  max-width: none !important;
  transform: translateX(-50%) !important;
  translate: 0 calc(-1 * var(--app-safe-bottom));
  border-radius: var(--app-radius-lg) !important;
  padding: var(--app-space-3) !important;
}

@media (min-width: 1100px) {
  .app-shell > .p-datepicker-panel.create-setlist-datepicker,
  .app-shell .p-datepicker-panel.create-setlist-datepicker {
    width: min(
      calc(30rem - 2 * var(--app-page-inline)),
      calc(100% - var(--app-safe-left) - var(--app-safe-right) - 2 * var(--app-page-inline))
    ) !important;
  }
}
</style>
