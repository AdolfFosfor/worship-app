import { primeLocaleFor } from '~/theme/primeLocales'

export default defineNuxtPlugin(({ vueApp }) => {
  const { locale } = useAppLocale()
  const primevue = vueApp.config.globalProperties.$primevue
  if (!primevue) return

  function apply() {
    primevue.config.locale = {
      ...primevue.config.locale,
      ...primeLocaleFor(locale.value),
    }
  }

  apply()
  watch(locale, apply)
})
