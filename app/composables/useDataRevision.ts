/** KeepAlive-страницы подтягивают данные, когда revision изменился. */
export function useDataRevision(key: string, opts?: { live?: boolean }) {
  const revision = useState(key, () => 0)

  function bump() {
    revision.value += 1
  }

  /** Возвращает markSynced — отметить, что данные уже свежие. */
  function syncOnActivate(reload: () => void | Promise<void>) {
    const seen = ref(revision.value)

    function markSynced() {
      seen.value = revision.value
    }

    function pullIfStale() {
      if (seen.value === revision.value) return
      markSynced()
      void reload()
    }

    onActivated(pullIfStale)

    if (opts?.live) {
      const pageActive = usePageActive()
      watch(revision, () => {
        if (pageActive.value) pullIfStale()
      })
    }

    return markSynced
  }

  return { bump, syncOnActivate }
}

export function useSongsRevision() {
  return useDataRevision('songs-data-revision')
}

/** KeepAlive / мутации сетов — перезагрузка pulse. */
export function useRepertoirePulseRevision() {
  const { bump, syncOnActivate } = useDataRevision('repertoire-pulse-revision', { live: true })
  const { pulsePeriod } = useOfflineLibraryState()
  return {
    bump() {
      bump()
      // Не обнуляем summary/songs: иначе активный экран пульса пустеет до reload.
      // Сбрасываем только метку кэша — fetch с force перезапишет данные.
      pulsePeriod.value = null
    },
    syncOnActivate,
  }
}

export function useSetlistsRevision() {
  const setlists = useDataRevision('setlists-data-revision')
  const pulse = useRepertoirePulseRevision()
  return {
    bump() {
      setlists.bump()
      pulse.bump()
    },
    syncOnActivate: setlists.syncOnActivate,
  }
}

/** Поднять все ревизии данных (live sync, PTR без хендлера). */
export function bumpAllRevisions() {
  useSongsRevision().bump()
  useSetlistsRevision().bump()
}
