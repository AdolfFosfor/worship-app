import { isEditableTarget } from '~/utils/dom'

/** Dev-only (владелец): Option/Alt + T → UI Lab в dev-режиме */
export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.dev) return
  const router = useRouter()

  window.addEventListener('keydown', (event) => {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    if (event.code !== 'KeyT' && event.key.toLowerCase() !== 't') return
    if (isEditableTarget(event.target)) return
    const { enabled, tab } = nuxtApp.runWithContext(() => useDevMode())
    if (!enabled.value) return
    event.preventDefault()
    tab.value = 'ui'
    if (router.currentRoute.value.path !== '/dev') void router.push('/dev')
  })
})
