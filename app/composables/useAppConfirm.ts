type AppConfirmOptions = {
  /** Главный вопрос / заголовок */
  title: string
  /** Пояснение под заголовком */
  message?: string
  acceptLabel?: string
  accept: () => void | Promise<void>
  /** После leave-анимации шита — снять swipe-peek */
  onHide?: () => void
}

type AppConfirmRequest = Required<Pick<AppConfirmOptions, 'title' | 'acceptLabel' | 'accept'>> & {
  message?: string
  danger: boolean
  onHide?: () => void
}

export function useAppConfirmState() {
  return useState<AppConfirmRequest | null>('app-confirm', () => null)
}

/** Confirm как top-sheet (Daylo-архитектура). */
export function useAppConfirm() {
  const state = useAppConfirmState()
  const { t } = useAppLocale()
  const haptics = useHaptics()

  /** Удаление / необратимое — красная кнопка */
  function requireDanger(options: AppConfirmOptions) {
    haptics.warning()
    state.value = { ...options, acceptLabel: options.acceptLabel ?? t('common.delete'), danger: true }
  }

  /** Обычное подтверждение (публикация и т.п.) — акцентная кнопка */
  function requireConfirm(options: AppConfirmOptions) {
    haptics.tap()
    state.value = { ...options, acceptLabel: options.acceptLabel ?? t('common.confirm'), danger: false }
  }

  return { requireDanger, requireConfirm }
}
