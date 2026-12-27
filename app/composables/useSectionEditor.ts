import type { SwipeAction } from '~/components/SwipeDeleteRow.vue'
import { icons } from '~/utils/icons'

/** Shared chrome for chart / lyrics section editors: labels, swipe actions, type menu anchor. */
export function useSectionEditor() {
  const { t } = useAppLocale()
  const typeMenu = ref<{ id: string; top: number; left: number } | null>(null)

  function sectionLabel(type: string) {
    return t(`chart.section.${type}`)
  }

  const swipeActions = computed<SwipeAction[]>(() => [
    { id: 'duplicate', label: t('common.duplicate'), icon: icons.copy, tone: 'accent' },
    { id: 'delete', label: t('common.delete'), icon: icons.trash, tone: 'danger' },
  ])

  function closeTypeMenu() {
    typeMenu.value = null
  }

  function toggleTypeMenu(event: MouseEvent, id: string) {
    if (typeMenu.value?.id === id) {
      closeTypeMenu()
      return
    }
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const shell = document.querySelector('.app-shell')?.getBoundingClientRect()
    const minLeft = (shell?.left ?? 0) + 8
    const maxLeft = (shell?.right ?? window.innerWidth) - 176
    typeMenu.value = {
      id,
      top: rect.bottom + 6,
      left: Math.max(minLeft, Math.min(rect.left, maxLeft)),
    }
  }

  return { sectionLabel, swipeActions, typeMenu, toggleTypeMenu, closeTypeMenu }
}
