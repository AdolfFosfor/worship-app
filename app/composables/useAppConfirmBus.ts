/**
 * Локальная шина confirm — как в Daylo.
 * Без PrimeVue ConfirmationEventBus (onHide/peek надёжнее через after-leave).
 */

export type AppConfirmRequest = {
  header?: string
  message?: string
  acceptLabel?: string
  rejectLabel?: string
  /** CSS-класс кнопки accept (danger / accent) */
  acceptClass?: string
  accept?: () => void
  reject?: () => void
  /** После leave-анимации шита — снять swipe-peek и т.п. */
  onHide?: () => void
}

type AppConfirmBusState = {
  nonce: number
  request: AppConfirmRequest | null
}

export function useAppConfirmBus() {
  const state = useState<AppConfirmBusState>('app-confirm-bus', () => ({
    nonce: 0,
    request: null,
  }))

  function require(request: AppConfirmRequest) {
    state.value = {
      nonce: state.value.nonce + 1,
      request,
    }
  }

  function close() {
    if (!state.value.request) return
    state.value = {
      nonce: state.value.nonce + 1,
      request: null,
    }
  }

  return {
    state,
    require,
    close,
  }
}
