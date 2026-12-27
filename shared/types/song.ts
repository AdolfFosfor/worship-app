import type { SongActivity, SongTempo, SongType } from '../songs/library'
import type { ChordChart } from './chordChart'
import type { EntityId, Timestamps } from './common'
import type { SongLyricsDoc } from './songLyrics'

/** Musical key label, e.g. "C", "Am", "F#". */
export type SongKey = string

export interface Song extends Timestamps {
  id: EntityId
  workspaceId: EntityId
  title: string
  /** Performer. Null until set. */
  artist: string | null
  key: SongKey
  /** Capo fret (0 = none). Chords are written as shapes with this capo. */
  capo: number
  /** Optional tempo in BPM; null when unset. */
  bpm: number | null
  /** Type slugs or custom labels. Empty until set. */
  types: string[]
  /** Catalog slugs or custom labels. Empty until set. */
  themes: string[]
  /** Meter such as 4/4. Null until set. */
  timeSignature: string | null
  /** Legacy / denormalized plain-text chord sheet. */
  chords: string | null
  /** Structured chord chart (preferred when present). */
  chordChart: ChordChart | null
  lyrics: string | null
  /** Structured lyrics + chord anchors (preferred when present). */
  lyricsDoc: SongLyricsDoc | null
  /** Plain lyrics + chords sheet, independent from chart and lyrics. */
  chordSheet?: string | null
  /** Key of the plain sheet, independent from `key`. */
  chordSheetKey?: SongKey | null
  youtubeUrl: string | null
  createdBy: EntityId | null
}

export interface SongInput {
  title: string
  artist?: string | null
  key: SongKey
  capo?: number
  bpm?: number | null
  types?: string[]
  themes?: string[]
  timeSignature?: string | null
  chords?: string | null
  chordChart?: ChordChart | null
  lyrics?: string | null
  lyricsDoc?: SongLyricsDoc | null
  chordSheet?: string | null
  chordSheetKey?: SongKey | null
  youtubeUrl?: string | null
}

export type { SongActivity, SongTempo, SongType }

/** Natural note letters for the key builder. */
export const KEY_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const
export type KeyLetter = (typeof KEY_LETTERS)[number]

export const KEY_ACCIDENTALS = ['', '#', 'b'] as const
export type KeyAccidental = (typeof KEY_ACCIDENTALS)[number]

/** All letter × accidental × major/minor combos from the key builder. */
export const COMMON_KEYS: readonly string[] = KEY_LETTERS.flatMap((letter) =>
  KEY_ACCIDENTALS.flatMap((accidental) =>
    (['', 'm'] as const).map((suffix) => `${letter}${accidental}${suffix}`),
  ),
)
