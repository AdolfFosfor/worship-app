/** Фуллскрин сцены аккордов/текста — переживает переход между песнями сет-листа. */
export function useStageFullscreen() {
  return useState('chord-stage-fullscreen', () => false)
}
