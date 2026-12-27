/** Отличает возврат назад (popstate / navigateAppBack) от обычного перехода. */
export function useNavigationDirection() {
  const isPop = useState('app-nav-is-pop', () => false)
  const installed = useState('app-nav-pop-listener', () => false)

  function markPopNavigation() {
    isPop.value = true
  }

  if (!installed.value) {
    installed.value = true
    window.addEventListener('popstate', markPopNavigation)
  }

  function consumePopNavigation(): boolean {
    const was = isPop.value
    isPop.value = false
    return was
  }

  return { isPopNavigation: readonly(isPop), markPopNavigation, consumePopNavigation }
}
