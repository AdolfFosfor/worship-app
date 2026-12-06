<script setup lang="ts">
import type { SongInput } from '~~/shared/types'
import type { SongExtraKind } from '~/components/SongForm.vue'
import { icons } from '~/utils/icons'

const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { createSong } = useSongs()
const toast = useToast()

const form = ref<SongInput>({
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
})
const busy = ref(false)
const songForm = ref<{ openExtra: (kind: SongExtraKind) => void } | null>(null)
const extrasMenuOpen = ref(false)

onMounted(() => {
  if (!workspace.canEditSongs) {
    void navigateTo('/songs', { replace: true })
  }
})

function toggleExtras() {
  extrasMenuOpen.value = !extrasMenuOpen.value
}

function pickExtra(kind: SongExtraKind) {
  // openExtra в том же жесте — proxy-focus; меню закрывает SongExtrasMenu
  songForm.value?.openExtra(kind)
}

async function save() {
  busy.value = true
  try {
    const song = await createSong(form.value)
    toast.add({ severity: 'success', summary: t('common.saved'), life: 2000 })
    await navigateTo(`/songs/${song.id}`, { replace: true })
  } catch (e) {
    const detail =
      e instanceof Error && e.message
        ? e.message
        : e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string'
          ? (e as { message: string }).message
          : t('common.saveFailed')
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail,
      life: 5000,
    })
  } finally {
    busy.value = false
  }
}

useAppHeader(() => ({
  title: t('songs.newTitle'),
}))
</script>

<template>
  <div class="app-page">
    <AppHeaderTrailing>
      <button
        key="extras"
        type="button"
        class="app-header-action"
        :aria-label="t('songs.ariaExtras')"
        aria-haspopup="menu"
        @click="toggleExtras"
      >
        <AppIcon :name="icons.extras" />
      </button>
    </AppHeaderTrailing>

    <SongExtrasMenu v-model:open="extrasMenuOpen" @pick="pickExtra" />

    <SongForm
      ref="songForm"
      v-model="form"
      :submit-label="t('common.add')"
      :busy="busy"
      @submit="save"
    />
  </div>
</template>
