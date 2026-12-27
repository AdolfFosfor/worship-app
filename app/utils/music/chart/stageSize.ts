import { localStore } from '~/utils/storage'

/** Уровень размера сцены: 1 (мин) … 5 (макс). Глобально на пользователя, не на песню. */
export type StageChordSize = number

export const STAGE_SIZE_MIN = 1
export const STAGE_SIZE_MAX = 5
const STAGE_SIZE_DEFAULT = 3

/** Один ключ на устройство/браузер — общий для всех песен. */
const KEY = 'worship-user-stage-size'
const LEGACY_KEY = 'worship-stage-chord-size'

const LEGACY_LABELS: Record<string, number> = {
  compact: 1,
  standard: 3,
  large: 5,
}

export function clampStageChordSize(value: unknown): StageChordSize {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return STAGE_SIZE_DEFAULT
  return Math.min(STAGE_SIZE_MAX, Math.max(STAGE_SIZE_MIN, Math.round(n)))
}

function parseStored(raw: string | null): StageChordSize | null {
  if (raw == null) return null
  if (raw in LEGACY_LABELS) return LEGACY_LABELS[raw]!
  const n = Number(raw)
  if (!Number.isFinite(n)) return null
  return clampStageChordSize(n)
}

export function readStageChordSize(): StageChordSize {
  const current = parseStored(localStore.get(KEY))
  if (current != null) return current

  // Миграция со старого ключа / S-M-L
  const legacy = parseStored(localStore.get(LEGACY_KEY))
  if (legacy == null) return STAGE_SIZE_DEFAULT
  localStore.set(KEY, String(legacy))
  localStore.remove(LEGACY_KEY)
  return legacy
}

export function writeStageChordSize(size: StageChordSize) {
  localStore.set(KEY, String(clampStageChordSize(size)))
}

export type StageSizeMode = 'chart' | 'lyrics'

/**
 * Контент масштабируется крупным шагом;
 * UI-хром — слабее, с полом на отступах.
 * У текста нижняя граница выше — без «микроскопических» вариантов.
 */
export function stageSizeCssVars(
  size: StageChordSize,
  mode: StageSizeMode = 'chart',
): Record<string, string> {
  const level = clampStageChordSize(size)
  const t = (level - STAGE_SIZE_MIN) / (STAGE_SIZE_MAX - STAGE_SIZE_MIN)
  // chart: 0.78…1.52; lyrics: 0.98…1.52 (мелкие уровни не ужимают текст)
  const contentMin = mode === 'lyrics' ? 0.98 : 0.78
  const contentMax = 1.52
  const chromeMin = mode === 'lyrics' ? 0.98 : 0.94
  const chromeMax = 1.04
  const content = contentMin + t * (contentMax - contentMin)
  const chrome = chromeMin + t * (chromeMax - chromeMin)
  return {
    '--stage-content': content.toFixed(3),
    '--stage-chrome': chrome.toFixed(3),
  }
}
