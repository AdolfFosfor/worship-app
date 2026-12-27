type AppHeaderConfig = {
  /** Заголовок для печатной анимации. */
  title?: string
  subtitle?: string | null
  /** Страница телепортит свой title (editable). */
  customTitle?: boolean
  /** Страница телепортит свой subtitle. */
  customSubtitle?: boolean
  /** Скрыть shell-header (login и т.п.). */
  visible?: boolean
  /** Ускоренная печать заголовка. */
  fastType?: boolean
}

type HeaderState = Required<AppHeaderConfig>

export function useAppHeaderState() {
  return useState<HeaderState>('app-shell-header', () => ({
    title: '',
    subtitle: null,
    customTitle: false,
    customSubtitle: false,
    visible: true,
    fastType: false,
  }))
}

/** Состояние печатной анимации (пишет AppShellHeader). */
export function useAppHeaderTyped() {
  return useState('app-shell-header-typed', () => ({ text: '', typing: false }))
}

let ownerSeq = 0

/**
 * Единый хедер в layout: страницы задают title/subtitle и Teleport trailing.
 * KeepAlive: только активный owner пишет title; уход снимает custom* флаги.
 */
export function useAppHeader(config: MaybeRefOrGetter<AppHeaderConfig>) {
  const state = useAppHeaderState()
  const owner = useState('app-shell-header-owner', () => 0)
  const myId = ++ownerSeq

  function sync() {
    owner.value = myId
    const next = toValue(config)
    state.value = {
      title: next.title ?? state.value.title,
      subtitle: next.subtitle ?? null,
      customTitle: next.customTitle ?? false,
      customSubtitle: next.customSubtitle ?? false,
      visible: next.visible ?? true,
      fastType: next.fastType ?? false,
    }
  }

  watch(
    () => toValue(config),
    () => {
      // Не перетираем хедер, если уже владеет другая (активная) страница
      if (owner.value !== 0 && owner.value !== myId) return
      sync()
    },
    { immediate: true, deep: true },
  )
  onActivated(sync)
  onDeactivated(() => {
    if (owner.value !== myId) return
    state.value.customTitle = false
    state.value.customSubtitle = false
  })
}
