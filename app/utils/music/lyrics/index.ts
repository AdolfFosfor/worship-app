export { lyricsBlockDisplayTitle } from './sectionTitle'
export {
  readSongViewMode,
  resolveSongViewMode,
  writeSongViewMode,
  type SongViewMode,
} from './viewMode'
export { normalizeLyricsDoc } from './normalize'
export { parsePlainLyrics, serializeLyricsDoc } from './parsePlain'
export {
  addLyricBlock,
  addLyricLine,
  duplicateLyricBlock,
  moveLyricBlock,
  removeLyricBlock,
  removeLyricLine,
  setLyricBlockType,
  setLyricLineText,
} from './ops'
