export type LiveEventKind =
  | 'song.created'
  | 'setlist.created'
  | 'setlist.song_added'
  | 'setlist.reordered'
  | 'member.added'

export interface LiveEvent {
  id: number
  kind: LiveEventKind
  actorName: string
  entityTitle: string
  workspaceTitle: string | null
}

export interface LiveStampResponse {
  stamp: number
  latestEventId: number
  events: LiveEvent[]
}
