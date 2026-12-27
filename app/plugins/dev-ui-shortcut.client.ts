import { isEditableTarget } from '~/utils/dom'

/** Dev-only: Option/Alt + T → /dev/ui */
export default defineNuxtPlugin(() => {
  if (!import.meta.dev) return
  const router = useRouter()

  window.addEventListener('keydown', (event) => {
    if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    if (event.code !== 'KeyT' && event.key.toLowerCase() !== 't') return
    if (isEditableTarget(event.target)) return
    event.preventDefault()
    if (router.currentRoute.value.path !== '/dev/ui') void router.push('/dev/ui')
  })
})
