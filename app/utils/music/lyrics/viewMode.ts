import { localStore } from '~/utils/storage'

export type SongViewMode = 'chart' | 'lyrics'

const KEY = 'worship-song-view-mode'

export function readSongViewMode(): SongViewMode {
  const v = localStore.get(KEY)
  // lyricsChords — бывший режим «Текст + аккорды»
  return v === 'lyrics' || v === 'lyricsChords' ? 'lyrics' : 'chart'
}

export function writeSongViewMode(mode: SongViewMode) {
  localStore.set(KEY, mode)
}

/** Pick a valid mode given what the song actually has. */
export function resolveSongViewMode(
  preferred: SongViewMode,
  hasChart: boolean,
  hasLyrics: boolean,
): SongViewMode {
  if (hasChart && hasLyrics) return preferred
  if (!hasChart && hasLyrics) return 'lyrics'
  return 'chart'
}
