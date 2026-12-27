<script setup lang="ts">
import type { SongInput } from '~~/shared/types'
import { emptySongInput } from '~/utils/mappers'

const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { createSong } = useSongs()
const { showSaveError, showSuccess } = useAppToast()

const form = ref<SongInput>(emptySongInput())
const busy = ref(false)

onMounted(() => {
  if (!workspace.canEditSongs) {
    void navigateTo('/songs', { replace: true })
  }
})

async function save() {
  busy.value = true
  try {
    const song = await createSong(form.value)
    showSuccess(t('common.saved'))
    await navigateTo(`/songs/${song.id}`, { replace: true })
  } catch (e) {
    showSaveError(e)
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
    <SongForm
      v-model="form"
      :submit-label="t('common.add')"
      :busy="busy"
      @submit="save"
    />
  </div>
</template>
