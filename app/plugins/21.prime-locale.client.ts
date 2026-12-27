import { primeLocales } from '~/theme/primeLocales'

export default defineNuxtPlugin(({ vueApp }) => {
  const { locale } = useAppLocale()
  const primevue = vueApp.config.globalProperties.$primevue
  if (!primevue) return

  watch(locale, (next) => {
    primevue.config.locale = { ...primevue.config.locale, ...primeLocales[next] }
  }, { immediate: true })
})
