import type { SetlistItemWithSong, Song } from '~~/shared/types'
import { soundingKey } from '~/utils/music/capo'
import { formatKeyDisplay } from '~/utils/music/keys'

/** Совпадает с default в songs.chord_sheet_sounding_key. */
const DEFAULT_PLAIN_SHEET_KEY = 'G'

type SongKeys = Pick<Song, 'key' | 'chordSheetKey'>

export function plainSheetKey(song: Pick<Song, 'chordSheetKey'>): string {
  return song.chordSheetKey?.trim() || DEFAULT_PLAIN_SHEET_KEY
}

/** Тональность песни в активном режиме отображения. */
export function songDisplayKey(song: SongKeys, plain: boolean): string {
  return plain ? plainSheetKey(song) : song.key
}

export function songDisplaySoundingKey(song: SongKeys & Pick<Song, 'capo'>, plain: boolean): string {
  return plain ? soundingKey(plainSheetKey(song), 0) : soundingKey(song.key, song.capo)
}

export function setlistItemOverrideKey(
  item: Pick<SetlistItemWithSong, 'key' | 'chordSheetKey'>,
  plain: boolean,
): string | null {
  return (plain ? item.chordSheetKey : item.key) ?? null
}

export function setlistItemDisplayKey(item: SetlistItemWithSong, plain: boolean): string {
  return setlistItemOverrideKey(item, plain) ?? songDisplayKey(item.song, plain)
}

/** Отдельный личный сдвиг тональности для каждого режима. */
export function keyViewPrefsId(songId: string, plain: boolean): string {
  return plain ? `${songId}:plain` : songId
}

/** `G · 72 · 4/4` для строк списков. */
export function songMetaLine(song: Pick<Song, 'bpm' | 'timeSignature'>, key: string): string {
  const parts = [formatKeyDisplay(key)]
  if (song.bpm) parts.push(String(song.bpm))
  if (song.timeSignature) parts.push(song.timeSignature)
  return parts.join(' · ')
}
