import type { SongLibraryFilters } from '~~/shared/songs/library'

export interface SongFilterGroup {
  field: keyof SongLibraryFilters
  kind: 'type' | 'theme' | 'tempo' | 'key' | 'meter' | 'activity'
  titleKey: string
  label: (value: string) => string
}

export function useSongFilterGroups(): SongFilterGroup[] {
  const { t, songTypeLabel, songThemeLabel } = useAppLocale()
  return [
    { field: 'types', kind: 'type', titleKey: 'songs.filter.types', label: songTypeLabel },
    { field: 'themes', kind: 'theme', titleKey: 'songs.filter.themes', label: songThemeLabel },
    { field: 'tempos', kind: 'tempo', titleKey: 'songs.filter.tempo', label: (v) => t(`songs.tempo.${v}`) },
    { field: 'keys', kind: 'key', titleKey: 'songs.filter.key', label: (v) => v },
    { field: 'timeSignatures', kind: 'meter', titleKey: 'songs.filter.meter', label: (v) => v },
    { field: 'activity', kind: 'activity', titleKey: 'songs.filter.activity', label: (v) => t(`songs.activity.${v}`) },
  ]
}
