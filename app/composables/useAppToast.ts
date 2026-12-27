import { errorDetail, errorMessage } from '~/utils/errors'

type ToastSeverity = 'success' | 'info' | 'warn' | 'error'

export function useAppToast() {
  const toast = useToast()
  const { t } = useAppLocale()

  function notify(severity: ToastSeverity, summary: string, detail?: string, life = 4000) {
    toast.add({ severity, summary, detail, life })
  }

  function showError(error: unknown, fallbackKey = 'common.error', summaryKey = 'common.error') {
    notify('error', t(summaryKey), errorMessage(error, t(fallbackKey)))
  }

  function showSaveError(error: unknown) {
    notify('error', t('common.error'), errorDetail(error, t('common.saveFailed')), 5000)
  }

  function showSuccess(summary: string, opts?: { detail?: string; life?: number }) {
    notify('success', summary, opts?.detail, opts?.life ?? 2000)
  }

  return { notify, showError, showSaveError, showSuccess }
}
