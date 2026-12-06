type AppConfirmOptions = {
  /** Главный вопрос / заголовок */
  title: string
  /** Пояснение под заголовком (опционально) */
  message?: string
  acceptLabel?: string
  rejectLabel?: string
  accept: () => void | Promise<void>
  /** Закрытие / Отмена — для async gate (route leave и т.п.) */
  reject?: () => void | Promise<void>
  /** После leave-анимации шита — снять swipe-peek */
  onHide?: () => void
}

/**
 * Confirm как top-sheet (Daylo-архитектура), без PrimeVue ConfirmDialog.
 */
export function useAppConfirm() {
  const { require } = useAppConfirmBus()
  const { t } = useAppLocale()
  const haptics = useHaptics()

  function openConfirm(
    options: AppConfirmOptions,
    opts: { acceptClass: string; warningHaptic: boolean },
  ) {
    if (opts.warningHaptic) haptics.warning()
    else haptics.tap()

    /** Один settle на accept/reject; onHide шита отдельно (peek). */
    let settled = false
    const settle = (kind: 'accept' | 'reject') => {
      if (settled) return
      settled = true
      if (kind === 'accept') void options.accept()
      else void options.reject?.()
    }

    require({
      header: options.title,
      message: options.message,
      acceptLabel: options.acceptLabel ?? t('common.confirm'),
      rejectLabel: options.rejectLabel ?? t('common.cancel'),
      acceptClass: opts.acceptClass,
      accept: () => settle('accept'),
      reject: () => settle('reject'),
      onHide: options.onHide,
    })
  }

  /** Удаление / необратимое — красная кнопка */
  function requireDanger(options: AppConfirmOptions) {
    openConfirm(
      {
        ...options,
        acceptLabel: options.acceptLabel ?? t('common.delete'),
      },
      { acceptClass: 'app-confirm__btn--danger', warningHaptic: true },
    )
  }

  /** Обычное подтверждение (публикация и т.п.) — акцентная кнопка */
  function requireConfirm(options: AppConfirmOptions) {
    openConfirm(options, {
      acceptClass: 'app-confirm__btn--accent',
      warningHaptic: false,
    })
  }

  return { requireDanger, requireConfirm }
}
