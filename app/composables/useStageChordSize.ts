import {
  clampStageChordSize,
  readStageChordSize,
  STAGE_SIZE_MAX,
  STAGE_SIZE_MIN,
  stageSizeCssVars,
  writeStageChordSize,
  type StageChordSize,
  type StageSizeMode,
} from '~/utils/music/chart/stageSize'

/** Глобальный размер сцены для всех песен (localStorage + общий useState). */
export function useStageChordSize(mode: StageSizeMode = 'chart') {
  const size = useState<StageChordSize>('worship-user-stage-size', readStageChordSize)
  const haptics = useHaptics()

  const canDecrease = computed(() => size.value > STAGE_SIZE_MIN)
  const canIncrease = computed(() => size.value < STAGE_SIZE_MAX)
  const styleVars = computed(() => stageSizeCssVars(size.value, mode))

  function syncFromStorage() {
    size.value = readStageChordSize()
  }

  function bump(delta: -1 | 1) {
    const next = clampStageChordSize(size.value + delta)
    if (next === size.value) return
    size.value = next
    writeStageChordSize(next)
    haptics.tick()
  }

  return {
    styleVars,
    canDecrease,
    canIncrease,
    decrease: () => bump(-1),
    increase: () => bump(1),
    syncFromStorage,
  }
}
