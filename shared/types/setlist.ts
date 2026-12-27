import type { EntityId, Timestamps } from './common'
import type { Song, SongKey } from './song'

export type SetlistStatus = 'draft' | 'published'

export interface Setlist extends Timestamps {
  id: EntityId
  workspaceId: EntityId
  title: string
  serviceDate: string
  status: SetlistStatus
  publishedAt: string | null
  publishedBy: EntityId | null
  createdBy: EntityId | null
  /** Число песен в сете (если загружено через count). */
  itemCount?: number
}

export interface SetlistItem {
  id: EntityId
  setlistId: EntityId
  songId: EntityId
  position: number
  /** Override key for this setlist only; null = use song.key */
  key: SongKey | null
  /** Override key for the plain display mode; null = use song.chordSheetKey */
  chordSheetKey?: SongKey | null
}

export interface SetlistItemWithSong extends SetlistItem {
  song: Song
}

export interface SetlistWithItems extends Setlist {
  items: SetlistItemWithSong[]
}

export interface SetlistInput {
  title: string
  serviceDate: string
}

/** Ответ участника на служение: Да / Возможно / Нет */
export type SetlistRsvpStatus = 'yes' | 'maybe' | 'no'

export interface SetlistRsvp {
  id: EntityId
  setlistId: EntityId
  memberId: EntityId
  status: SetlistRsvpStatus
  createdAt: string
  updatedAt: string
}
