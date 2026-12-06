export type SongViewMode = 'chart' | 'lyrics' | 'lyricsChords'

const KEY = 'worship-song-view-mode'

/** Текст + аккорды — только local/dev (бета). */
export function isLyricsChordsModeEnabled() {
  return import.meta.dev
}

function sanitizeMode(mode: SongViewMode): SongViewMode {
  if (mode === 'lyricsChords' && !isLyricsChordsModeEnabled()) return 'lyrics'
  return mode
}

export function readSongViewMode(): SongViewMode {
  if (!import.meta.client) return 'chart'
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'chart' || v === 'lyrics' || v === 'lyricsChords') {
      return sanitizeMode(v)
    }
  } catch {
    // ignore
  }
  return 'chart'
}

export function writeSongViewMode(mode: SongViewMode) {
  if (!import.meta.client) return
  try {
    localStorage.setItem(KEY, sanitizeMode(mode))
  } catch {
    // ignore
  }
}

/** Pick a valid mode given what the song actually has. */
export function resolveSongViewMode(
  preferred: SongViewMode,
  hasChart: boolean,
  hasLyrics: boolean,
): SongViewMode {
  const mode = sanitizeMode(preferred)
  if (hasChart && hasLyrics) return mode
  if (hasChart) return 'chart'
  if (hasLyrics) return mode === 'lyricsChords' ? 'lyricsChords' : 'lyrics'
  return 'chart'
}
