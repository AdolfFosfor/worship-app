/** Ручное открытие окна выбора режима отображения. */
export function useDisplayModePrompt() {
  return useState('display-mode-prompt-manual', () => false)
}
