import {
  hapticFeedback,
  type ImpactHapticFeedbackStyle,
  type NotificationHapticFeedbackType,
} from '@tma.js/sdk-vue'

function fire(run: () => void) {
  try {
    if (hapticFeedback.isSupported()) run()
  } catch {
    // вне Telegram / без поддержки — тихий no-op
  }
}

const impact = (style: ImpactHapticFeedbackStyle = 'light') => fire(() => hapticFeedback.impactOccurred(style))
const notification = (type: NotificationHapticFeedbackType) => fire(() => hapticFeedback.notificationOccurred(type))

/** Telegram Mini App haptic feedback (Bot API 6.1+). */
const haptics = {
  impact,
  /** Тап по кнопке / chip */
  tap: () => impact('light'),
  /** Старт drag / важное действие */
  grab: () => impact('medium'),
  /** Drop / commit reorder */
  drop: () => impact('rigid'),
  /** Переключение сегментов / капо / слот drop */
  tick: () => fire(() => hapticFeedback.selectionChanged()),
  success: () => notification('success'),
  warning: () => notification('warning'),
  error: () => notification('error'),
}

export function useHaptics() {
  return haptics
}
