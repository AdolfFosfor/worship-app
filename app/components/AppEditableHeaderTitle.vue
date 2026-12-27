<script setup lang="ts">
/** Редактируемый заголовок в shell-header. */
const props = defineProps<{
  /** Отображаемое значение; null — сущности ещё нет. */
  value: string | null | undefined
  active: boolean
  label: string
  busy?: boolean
  /** Нормализация введённого текста перед сохранением. */
  normalize?: (typed: string) => string
  /** Как показать нормализованное значение. */
  display?: (value: string) => string
  /** Сохранение; при ошибке компонент вернёт прежний текст. */
  save: (next: string) => Promise<unknown>
}>()

const TITLE_MAX_LEN = 48

const haptics = useHaptics()
const { showError } = useAppToast()
const el = ref<HTMLElement | null>(null)
const focused = ref(false)
let saving = false

function show(value: string) {
  return props.display ? props.display(value) : value
}

function write(text: string) {
  if (el.value && el.value.textContent !== text) el.value.textContent = text
}

function restore() {
  if (props.value != null) write(show(props.value))
}

watch(
  [el, () => (props.value == null ? null : show(props.value))],
  async () => {
    await nextTick()
    if (!focused.value) restore()
  },
)

function placeCaretAtEnd() {
  if (!el.value) return
  const range = document.createRange()
  range.selectNodeContents(el.value)
  range.collapse(false)
  const sel = window.getSelection()
  sel?.removeAllRanges()
  sel?.addRange(range)
}

function beginEdit() {
  if (focused.value) return
  focused.value = true
  restore()
}

function onPointerDown(event: PointerEvent) {
  // preventDefault — браузер не ставит каретку в точку клика (без вспышки)
  event.preventDefault()
  if (!el.value || props.value == null) return
  if (!focused.value) {
    beginEdit()
    haptics.tap()
  }
  el.value.focus({ preventScroll: true })
  placeCaretAtEnd()
}

function onFocus() {
  if (props.value == null) return
  beginEdit()
  placeCaretAtEnd()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    event.preventDefault()
    el.value?.blur()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    restore()
    el.value?.blur()
  }
}

function roomLeft() {
  const selected = window.getSelection()?.toString().length ?? 0
  return TITLE_MAX_LEN - ((el.value?.innerText || '').length - selected)
}

function onBeforeInput(event: Event) {
  const e = event as InputEvent
  if (!e.inputType.startsWith('insert') || !el.value) return
  if ((e.data?.length ?? 1) > roomLeft()) e.preventDefault()
}

function onPaste(event: ClipboardEvent) {
  event.preventDefault()
  if (!el.value) return
  const room = roomLeft()
  if (room <= 0) return
  const paste = event.clipboardData?.getData('text/plain') ?? ''
  document.execCommand('insertText', false, paste.slice(0, room))
}

async function commit() {
  focused.value = false
  const prev = props.value
  if (prev == null || saving || props.busy) return

  const typed = (el.value?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LEN)
  if (!typed) {
    restore()
    return
  }
  const next = props.normalize ? props.normalize(typed) : typed
  write(show(next))
  if (next === prev) return

  saving = true
  try {
    await props.save(next)
  } catch (e) {
    write(show(prev))
    showError(e, 'common.saveFailed')
  } finally {
    saving = false
  }
}

defineExpose({ blur: () => el.value?.blur() })
</script>

<template>
  <AppHeaderPortal :active="active" target="title">
    <h1
      v-show="active"
      ref="el"
      class="app-header-editable-title app-header-editable-title--editable"
      :class="{ 'is-editing': focused }"
      contenteditable="true"
      spellcheck="false"
      :aria-label="label"
      @pointerdown="onPointerDown"
      @focus="onFocus"
      @blur="commit"
      @keydown="onKeydown"
      @beforeinput="onBeforeInput"
      @paste="onPaste"
    />
  </AppHeaderPortal>
</template>
