import {
  clampStageChordSize,
  readStageChordSize,
  STAGE_SIZE_DEFAULT,
  STAGE_SIZE_MAX,
  STAGE_SIZE_MIN,
  stageSizeCssVars,
  writeStageChordSize,
  type StageChordSize,
  type StageSizeMode,
} from '~/utils/music/chart/stageSize'

/** Глобальный размер сцены для всех песен (localStorage + общий useState). */
export function useStageChordSize(mode: StageSizeMode = 'chart') {
  const size = useState<StageChordSize>('worship-user-stage-size', () =>
    import.meta.client ? readStageChordSize() : STAGE_SIZE_DEFAULT,
  )
  const haptics = useHaptics()
  const hydrated = useState('worship-user-stage-size-hydrated', () => false)

  const canDecrease = computed(() => size.value > STAGE_SIZE_MIN)
  const canIncrease = computed(() => size.value < STAGE_SIZE_MAX)
  const styleVars = computed(() => stageSizeCssVars(size.value, mode))

  function syncFromStorage() {
    if (!import.meta.client) return
    size.value = readStageChordSize()
    hydrated.value = true
  }

  function setSize(next: StageChordSize) {
    const clamped = clampStageChordSize(next)
    if (clamped === size.value) return false
    size.value = clamped
    writeStageChordSize(clamped)
    return true
  }

  function bump(delta: -1 | 1) {
    if (!setSize(size.value + delta)) return
    haptics.tick()
  }

  function decrease() {
    bump(-1)
  }

  function increase() {
    bump(1)
  }

  onMounted(() => {
    if (!hydrated.value) syncFromStorage()
  })

  return {
    size,
    styleVars,
    canDecrease,
    canIncrease,
    decrease,
    increase,
    setSize,
    syncFromStorage,
  }
}
