<script setup lang="ts">
import { REPERTOIRE_THRESHOLDS } from '~~/shared/repertoire/thresholds'
import type { RepertoireSongStat } from '~~/shared/types'

const props = defineProps<{
  /** Суффикс ключей repertoire.section* / empty*Title / empty*Desc. */
  name: 'Frequent' | 'Stale' | 'New'
  songs: RepertoireSongStat[]
  variant?: 'default' | 'frequent' | 'stale'
  popularityMax?: number
  badge?: (song: RepertoireSongStat) => string | undefined
  swipeAdd?: boolean
  heldId?: string | null
}>()

const emit = defineEmits<{
  addToSetlist: [songId: string]
}>()

const { t } = useAppLocale()
const preview = REPERTOIRE_THRESHOLDS.sectionPreviewLimit
const expanded = ref(false)
const visible = computed(() => (expanded.value ? props.songs : props.songs.slice(0, preview)))
</script>

<template>
  <AppSection sticky :title="t(`repertoire.section${name}`)">
    <AppEmptyState
      v-if="!songs.length"
      :title="t(`repertoire.empty${name}Title`)"
      :description="t(`repertoire.empty${name}Desc`)"
    />
    <div v-else class="app-list-cards">
      <SongStatRow
        v-for="song in visible"
        :key="song.songId"
        :song="song"
        :variant="variant"
        :popularity-max="popularityMax"
        :badge="badge?.(song)"
        :swipe-add="swipeAdd"
        :held="heldId === song.songId"
        @add-to-setlist="emit('addToSetlist', song.songId)"
      />
      <button
        v-if="songs.length > preview"
        type="button"
        class="pulse-section__more"
        @click="expanded = !expanded"
      >
        {{ expanded ? t('repertoire.showLess') : t('repertoire.showAll', { count: songs.length }) }}
      </button>
    </div>
  </AppSection>
</template>

<style scoped>
.pulse-section__more {
  width: 100%;
  margin-top: 0.1rem;
  border: 0;
  border-radius: var(--app-radius);
  background: transparent;
  min-height: 2.75rem;
  color: var(--app-accent-text);
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  cursor: pointer;
}
</style>
