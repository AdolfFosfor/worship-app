<script setup lang="ts">
import { canonicalizeSessionTitle } from '~~/shared/i18n/messages'
import type { Setlist } from '~~/shared/types'
import { localDayKey } from '~/utils/dates'
import type { InputTextRef } from '~/utils/dom'
import { icons } from '~/utils/icons'

const open = defineModel<boolean>('open', { default: false })

const props = withDefaults(
  defineProps<{
    /** false — не уходить на страницу сета (свайп «в сет» → создать и остаться) */
    navigateOnCreate?: boolean
  }>(),
  { navigateOnCreate: true },
)

const emit = defineEmits<{
  created: [setlist: Setlist]
}>()

const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { createSetlist } = useSetlists()
const { showError, showSuccess } = useAppToast()

const title = ref('')
const serviceDate = ref<Date>(new Date())
const busy = ref(false)
const canSave = computed(() => Boolean(title.value.trim() && serviceDate.value) && !busy.value)

const focusProxy = ref<{ focus: () => void, blur: () => void } | null>(null)
const titleInput = ref<InputTextRef>(null)

function focusTitle() {
  const el = titleInput.value?.$el
  el?.focus({ preventScroll: true })
  el?.select()
}

/** Вызывать из клика — proxy-focus до монтирования sheet (iOS). */
function openSheet() {
  if (!workspace.canEditSetlists) return
  focusProxy.value?.focus()
  open.value = true
}

function onAfterEnter() {
  void nextTick(() => {
    focusTitle()
    window.setTimeout(focusTitle, 40)
  })
}

watch(open, (next) => {
  if (!next) {
    titleInput.value?.$el?.blur()
    focusProxy.value?.blur()
    return
  }
  if (!workspace.canEditSetlists) {
    open.value = false
    return
  }
  title.value = t('setlists.defaultTitle')
  serviceDate.value = new Date()
  busy.value = false
})

async function save() {
  if (!canSave.value) return
  busy.value = true
  try {
    const setlist = await createSetlist({
      title: canonicalizeSessionTitle(title.value.trim()),
      serviceDate: localDayKey(serviceDate.value),
    })
    open.value = false
    emit('created', setlist)
    if (props.navigateOnCreate) {
      showSuccess(t('common.created'))
      await navigateTo(`/setlists/${setlist.id}`)
    }
  } catch (e) {
    showError(e, 'setlists.createFailed')
  } finally {
    busy.value = false
  }
}

defineExpose({ open: openSheet })
</script>

<template>
  <AppFocusProxy ref="focusProxy" />

  <AppTopSheet
    v-model:open="open"
    :aria-label="t('setlists.newTitle')"
    :dismissable="!busy"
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
        <!-- Выбор даты в календаре — сразу создать, если название уже заполнено. -->
        <DatePicker
          v-model="serviceDate"
          class="w-full"
          show-icon
          :manual-input="false"
          append-to=".app-shell"
          @date-select="save"
        />
      </label>

      <button
        type="submit"
        class="create-setlist-sheet__submit"
        :disabled="!canSave"
      >
        <AppIcon v-if="!busy" :name="icons.add" size="1.15rem" />
        {{ busy ? t('common.saving') : t('common.create') }}
      </button>
    </form>
  </AppTopSheet>
</template>

<style scoped>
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
</style>
