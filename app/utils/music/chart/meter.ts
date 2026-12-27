import type { TimeSignature } from '~~/shared/types'

/**
 * Suggested max chord duration in pulses for one bar.
 * Compound (x/8): grouped in threes → 6/8→2, 9/8→3, 12/8→4.
 */
const BAR_PULSES: Record<TimeSignature, number> = {
  '2/4': 2,
  '3/4': 3,
  '4/4': 4,
  '6/8': 2,
  '9/8': 3,
  '12/8': 4,
}

export function barPulses(ts: TimeSignature): number {
  return BAR_PULSES[ts] ?? BAR_PULSES['4/4']
}

export function isValidTimeSignature(value: string | null | undefined): value is TimeSignature {
  return Boolean(value) && Object.hasOwn(BAR_PULSES, value!)
}
