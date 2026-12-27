import type {
  DbSetlist,
  DbSetlistItem,
  DbSetlistRsvp,
  DbSong,
  DbSongMemberNote,
  DbWorkspace,
  DbWorkspaceMember,
  Setlist,
  SetlistItem,
  SetlistItemWithSong,
  SetlistWithItems,
  SetlistRsvp,
  Song,
  SongInput,
  SongMemberNote,
  Workspace,
  WorkspaceMember,
} from '~~/shared/types'
import {
  normalizeArtist,
  normalizeSongTags,
  normalizeTimeSignature,
} from '~~/shared/songs/library'
import { normalizeChordChart } from '~/utils/music/chart'
import { normalizeLyricsDoc } from '~/utils/music/lyrics'

export function mapWorkspace(row: DbWorkspace): Workspace {
  return {
    id: row.id,
    name: row.name,
    inviteCode: row.invite_code,
    baktishtStyle: row.baktisht_style === true,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mapMember(row: DbWorkspaceMember): WorkspaceMember {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id,
    role: row.role,
    roleTitle: row.role_title ?? null,
    displayName: row.display_name,
    avatarUrl: row.avatar_url ?? null,
    displayModePromptSeen: row.display_mode_prompt_seen === true,
    createdAt: row.created_at,
  }
}

function normalizeBpm(value: number | null | undefined): number | null {
  if (value == null || !Number.isFinite(value)) return null
  const n = Math.round(value)
  if (n < 30 || n > 300) return null
  return n
}

export function mapSong(row: DbSong): Song {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    title: row.title,
    artist: normalizeArtist(row.artist),
    key: row.key,
    capo: Number.isFinite(row.capo) ? Math.max(0, Math.min(11, row.capo)) : 0,
    bpm: normalizeBpm(row.bpm),
    types: normalizeSongTags(row.types),
    themes: normalizeSongTags(row.themes),
    timeSignature: normalizeTimeSignature(row.time_signature),
    chords: row.chords,
    chordChart: normalizeChordChart(row.chord_chart),
    lyrics: row.lyrics,
    lyricsDoc: normalizeLyricsDoc(row.lyrics_doc),
    chordSheet: row.chord_sheet ?? null,
    chordSheetKey: row.chord_sheet_key ?? null,
    youtubeUrl: row.youtube_url,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function emptySongInput(): SongInput {
  return {
    title: '',
    artist: null,
    key: 'G',
    capo: 0,
    bpm: null,
    types: [],
    themes: [],
    timeSignature: null,
    chords: null,
    chordChart: null,
    lyrics: '',
    lyricsDoc: null,
    youtubeUrl: '',
  }
}

export function songToInput(song: Song): SongInput {
  return {
    title: song.title,
    artist: song.artist,
    key: song.key,
    capo: song.capo,
    bpm: song.bpm,
    types: song.types,
    themes: song.themes,
    timeSignature: song.timeSignature,
    chords: song.chords,
    chordChart: song.chordChart,
    lyrics: song.lyrics,
    lyricsDoc: song.lyricsDoc,
    // undefined у старого кэша — не затираем колонку при сохранении
    chordSheet: song.chordSheet,
    chordSheetKey: song.chordSheetKey,
    youtubeUrl: song.youtubeUrl,
  }
}

type DbSetlistWithItemCount = DbSetlist & {
  setlist_items?: Array<{ count: number }> | null
}

export function mapSetlist(row: DbSetlist | DbSetlistWithItemCount): Setlist {
  const countRow = 'setlist_items' in row ? row.setlist_items?.[0] : undefined
  const itemCount = typeof countRow?.count === 'number' ? countRow.count : undefined
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    title: row.title,
    serviceDate: row.service_date,
    status: row.status === 'published' ? 'published' : 'draft',
    publishedAt: row.published_at ?? null,
    publishedBy: row.published_by ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    itemCount,
  }
}

export function mapSetlistItem(row: DbSetlistItem): SetlistItem {
  return {
    id: row.id,
    setlistId: row.setlist_id,
    songId: row.song_id,
    position: row.position,
    key: row.key,
    chordSheetKey: row.chord_sheet_key ?? null,
  }
}

export type SetlistItemJoinRow = DbSetlistItem & { songs: DbSong | null }
export type SetlistJoinRow = DbSetlist & { setlist_items?: SetlistItemJoinRow[] | null }
export const SETLIST_WITH_ITEMS_SELECT = '*, setlist_items(*, songs(*))'

export function mapSetlistItemWithSong(row: SetlistItemJoinRow): SetlistItemWithSong | null {
  return row.songs ? { ...mapSetlistItem(row), song: mapSong(row.songs) } : null
}

export function mapSetlistWithItems(row: SetlistJoinRow): SetlistWithItems {
  const items = (row.setlist_items ?? [])
    .flatMap((item) => mapSetlistItemWithSong(item) ?? [])
    .sort((a, b) => a.position - b.position)
  return { ...mapSetlist(row), items }
}

/** Ближайший опубликованный сет, начиная с today. */
export function findUpcomingSetlist<T extends Setlist>(list: T[], today: string): T | null {
  let next: T | null = null
  for (const item of list) {
    if (item.status !== 'published' || item.serviceDate < today) continue
    if (!next || item.serviceDate < next.serviceDate) next = item
  }
  return next
}

export function mapSetlistRsvp(row: DbSetlistRsvp): SetlistRsvp {
  return {
    id: row.id,
    setlistId: row.setlist_id,
    memberId: row.member_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapSectionNotes(raw: DbSongMemberNote['section_notes']): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim()) out[key] = value.trim()
  }
  return out
}

export function mapSongMemberNote(row: DbSongMemberNote): SongMemberNote {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    songId: row.song_id,
    memberId: row.member_id,
    body: row.body ?? '',
    sectionNotes: mapSectionNotes(row.section_notes),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
