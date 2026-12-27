<script setup lang="ts">
import { errorMessage } from '~/utils/errors'
import type { SongInput } from '~~/shared/types'
import { navigateAppBack } from '~/composables/useTelegramBackButton'
import { clearKeyViewPrefs } from '~/utils/music/keyViewPrefs'
import { keyViewPrefsId, plainSheetKey } from '~/utils/music/displayMode'
import { emptySongInput, songToInput } from '~/utils/mappers'
import { icons } from '~/utils/icons'
import { safeInternalPath } from '~/utils/safeInternalPath'

const route = useRoute()
const auth = useAuthStore()
const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { getSong, updateSong } = useSongs()
const { syncOnActivate: syncSongsOnActivate } = useSongsRevision()
const { showSaveError, showSuccess } = useAppToast()

const id = computed(() => String(route.params.id))
const form = ref<SongInput>(emptySongInput())
const loading = ref(true)
const busy = ref(false)
const error = ref<string | null>(null)
const baseline = ref<string | null>(null)
const dirty = computed(
  () => baseline.value != null && JSON.stringify(form.value) !== baseline.value,
)

/**
 * Контекст сет-листа при выходе из редактора.
 * После смены key/capo не тащим stale `?key=` — иначе stage залипает на старой тональности.
 */
function songViewTarget(opts?: { dropKey?: boolean }) {
  const from = safeInternalPath(route.query.from, '')
  const key =
    opts?.dropKey
      ? ''
      : typeof route.query.key === 'string'
        ? route.query.key
        : ''
  return {
    path: `/songs/${id.value}`,
    query: {
      ...(from ? { from } : {}),
      ...(key ? { key } : {}),
    },
  }
}

function applySongInput(input: SongInput) {
  form.value = input
  baseline.value = JSON.stringify(input)
}

async function loadSong(opts?: { quiet?: boolean }) {
  if (!opts?.quiet) loading.value = true
  try {
    const song = await getSong(id.value, opts?.quiet ? undefined : { force: true })
    applySongInput(songToInput(song))
    error.value = null
  } catch (e) {
    if (!opts?.quiet || !baseline.value) {
      error.value = errorMessage(e, t('common.notFound'))
    }
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  if (!workspace.canEditSongs) {
    await navigateTo(songViewTarget(), { replace: true })
    return
  }
  await loadSong()
})

watch(
  () => workspace.canEditSongs,
  (canEdit) => {
    if (!canEdit) void navigateTo(songViewTarget(), { replace: true })
  },
)

/** KeepAlive: после save на view baseline иначе остаётся старым (Am→Gm→Am = «не dirty»). */
const markSongsSynced = syncSongsOnActivate(() => loadSong({ quiet: true }))

async function save() {
  busy.value = true
  try {
    const before = baseline.value ? (JSON.parse(baseline.value) as SongInput) : null
    const plain = workspace.baktishtStyle
    const keyOrCapoChanged = Boolean(
      before
      && (plain
        ? plainSheetKey(before) !== plainSheetKey(form.value)
        : before.key !== form.value.key || before.capo !== form.value.capo),
    )
    const saved = await updateSong(id.value, form.value)
    applySongInput(songToInput(saved))
    markSongsSynced()
    if (keyOrCapoChanged) clearKeyViewPrefs(keyViewPrefsId(id.value, plain), auth.user?.id)
    showSuccess(t('common.saved'))
    // replace: иначе view→edit→view и Back в TMA зацикливается
    await navigateTo(songViewTarget({ dropKey: keyOrCapoChanged }), { replace: true })
  } catch (e) {
    showSaveError(e)
  } finally {
    busy.value = false
  }
}

useAppHeader(() => ({
  title: t('songs.editTitle'),
}))
</script>

<template>
  <div class="app-page">
    <AppLoading v-if="loading" />
    <AppError v-else-if="error" :message="error" @retry="$router.go(0)" />
    <SongForm
      v-else
      v-model="form"
      :busy="busy"
      :show-save="dirty"
      @submit="save"
    >
      <template #secondary>
        <button type="button" class="song-edit__open" @click="navigateAppBack()">
          <AppIcon :name="icons.music" size="1.05rem" />
          {{ t('songs.openSong') }}
        </button>
      </template>
    </SongForm>
  </div>
</template>

<style scoped>
.song-edit__open {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  width: 100%;
  min-height: 2.875rem;
  padding: 0 0.95rem;
  border: 0;
  border-radius: var(--app-radius-lg);
  background: var(--app-surface);
  color: var(--app-accent-text);
  font: inherit;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background-color var(--app-duration) var(--app-ease),
    transform var(--app-duration) var(--app-ease);
}

.song-edit__open:active {
  background: var(--app-press);
  transform: scale(0.98);
}
</style>
