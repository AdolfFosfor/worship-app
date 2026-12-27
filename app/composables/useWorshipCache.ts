import type { SetlistWithItems, Song } from '~~/shared/types'

function withoutKey<T>(record: Record<string, T>, id: string): Record<string, T> {
  if (!(id in record)) return record
  const { [id]: _removed, ...rest } = record
  return rest
}

/** Сет-лист, открытый в контексте сцены. */
export function useStageSetlist() {
  return useState<SetlistWithItems | null>('chord-stage-setlist', () => null)
}

export function useUpcomingSetlist() {
  return useState<SetlistWithItems | null>('setlists-upcoming-cache', () => null)
}

/** Кэш полных песен по id — листание сет-листа без повторных запросов. */
export function useSongCache() {
  const songById = useState<Record<string, Song>>('songs-by-id-cache', () => ({}))

  function peekSong(id: string): Song | null {
    return songById.value[id] ?? null
  }

  function rememberSong(song: Song) {
    if (songById.value[song.id] === song) return
    songById.value = { ...songById.value, [song.id]: song }
  }

  function rememberSongs(songs: Song[]) {
    const next = { ...songById.value }
    let changed = false
    for (const song of songs) {
      // Не откатывать свежий updateSong вложенным song из сет-листа
      const prev = next[song.id]
      if (prev && prev.updatedAt >= song.updatedAt) continue
      next[song.id] = song
      changed = true
    }
    if (changed) songById.value = next
  }

  function forgetSong(id: string) {
    songById.value = withoutKey(songById.value, id)
  }

  function clearSongs() {
    songById.value = {}
  }

  return { songById, peekSong, rememberSong, rememberSongs, forgetSong, clearSongs }
}

/** Кэш сет-листов с песнями — home → setlist → songs без вспышек loading. */
export function useSetlistCache() {
  const setlistById = useState<Record<string, SetlistWithItems>>('setlists-by-id-cache', () => ({}))

  function peekSetlist(id: string): SetlistWithItems | null {
    return setlistById.value[id] ?? null
  }

  function rememberSetlist(setlist: SetlistWithItems) {
    setlistById.value = { ...setlistById.value, [setlist.id]: setlist }
  }

  function forgetSetlist(id: string) {
    setlistById.value = withoutKey(setlistById.value, id)
  }

  function clearSetlists() {
    setlistById.value = {}
  }

  /** После updateSong — патч nested song в кэше сет-листов / upcoming stage. */
  function patchSongInSetlists(song: Song) {
    const patch = (setlist: SetlistWithItems): SetlistWithItems => {
      if (!setlist.items.some((item) => item.songId === song.id)) return setlist
      return {
        ...setlist,
        items: setlist.items.map((item) => (item.songId === song.id ? { ...item, song } : item)),
      }
    }

    let changed = false
    const next = { ...setlistById.value }
    for (const [id, setlist] of Object.entries(next)) {
      const patched = patch(setlist)
      if (patched === setlist) continue
      next[id] = patched
      changed = true
    }
    if (changed) setlistById.value = next

    const stageSetlist = useStageSetlist()
    if (stageSetlist.value) stageSetlist.value = patch(stageSetlist.value)
  }

  return { setlistById, peekSetlist, rememberSetlist, forgetSetlist, clearSetlists, patchSongInSetlists }
}

/**
 * Прогрев ближайшего сета: кэш сет-листа + все треки + контекст фуллскрина + чанки роутов.
 */
export function warmSetlistSession(setlist: SetlistWithItems) {
  useSetlistCache().rememberSetlist(setlist)
  useSongCache().rememberSongs(setlist.items.map((item) => item.song))

  const stageSetlist = useStageSetlist()
  if (!stageSetlist.value || stageSetlist.value.id === setlist.id) {
    stageSetlist.value = setlist
  }

  void preloadRouteComponents(`/setlists/${setlist.id}`)
  const first = setlist.items[0]
  if (first) void preloadRouteComponents(`/songs/${first.songId}`)
}
