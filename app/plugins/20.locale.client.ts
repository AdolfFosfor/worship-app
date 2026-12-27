/**
 * Синк локали: смена language_code Telegram → новый UI-язык;
 * иначе сохраняется выбор из настроек.
 */
export default defineNuxtPlugin(() => {
  const { syncLocaleFromTelegram } = useAppLocale()
  syncLocaleFromTelegram()

  const telegram = useTelegramApp()

  watch(
    () => telegram.user.value?.language_code,
    () => syncLocaleFromTelegram(),
    { flush: 'post' },
  )

  requestAnimationFrame(() => syncLocaleFromTelegram())
})
