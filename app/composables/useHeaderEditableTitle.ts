/** Сначала печать title в shell, затем (если canEdit) — Teleport editable. */
export function useHeaderEditableTitle(options: {
  title: MaybeRefOrGetter<string>
  canEdit: MaybeRefOrGetter<boolean>
  /** Сброс reveal при смене сущности (id песни/сета). */
  entityKey: MaybeRefOrGetter<string | null | undefined>
  customSubtitle?: MaybeRefOrGetter<boolean>
}) {
  const typed = useAppHeaderTyped()
  const revealed = ref(false)
  const revealEditable = computed(() => revealed.value && toValue(options.canEdit) && Boolean(toValue(options.title)))

  useAppHeader(() => ({
    title: toValue(options.title),
    fastType: true,
    customTitle: revealEditable.value,
    customSubtitle: toValue(options.customSubtitle) ?? false,
  }))

  function tryReveal() {
    const title = toValue(options.title)
    if (!toValue(options.canEdit) || !title) revealed.value = false
    else if (!typed.value.typing && typed.value.text === title) revealed.value = true
  }

  function resetReveal() {
    revealed.value = false
    void nextTick(tryReveal)
  }

  watch([() => toValue(options.entityKey), () => toValue(options.title)], resetReveal)
  onActivated(resetReveal)
  onDeactivated(() => {
    revealed.value = false
  })
  watch([typed, () => toValue(options.title), () => toValue(options.canEdit)], tryReveal, { immediate: true })

  return { revealEditable }
}
