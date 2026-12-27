<script setup lang="ts">
import type { SongInput } from '~~/shared/types'
import type { SongExtraKind } from '~/components/SongForm.vue'
import { navigateAppBack } from '~/composables/useTelegramBackButton'
import { clearKeyViewPrefs } from '~/utils/music/keyViewPrefs'
import { keyViewPrefsId, plainSheetKey } from '~/utils/music/displayMode'
import { songToInput } from '~/utils/mappers'
import { icons } from '~/utils/icons'
import { safeInternalPath } from '~/utils/safeInternalPath'

const route = useRoute()
const auth = useAuthStore()
const workspace = useWorkspaceStore()
const { t } = useAppLocale()
const { getSong, updateSong } = useSongs()
const { syncSongsOnActivate } = useSongsRevision()
const toast = useToast()

const id = computed(() => String(route.params.id))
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
const loading = ref(true)
const busy = ref(false)
const error = ref<string | null>(null)
const baseline = ref<string | null>(null)
const songForm = ref<{ openExtra: (kind: SongExtraKind) => void } | null>(null)
const extrasMenuOpen = ref(false)

function fingerprint(input: SongInput): string {
  return JSON.stringify(input)
}

const dirty = computed(
  () => baseline.value != null && fingerprint(form.value) !== baseline.value,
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
  baseline.value = fingerprint(input)
}

async function loadSong(opts?: { quiet?: boolean }) {
  if (!opts?.quiet) loading.value = true
  try {
    const song = await getSong(id.value, opts?.quiet ? undefined : { force: true })
    applySongInput(songToInput(song))
    error.value = null
  } catch (e) {
    if (!opts?.quiet || !baseline.value) {
      error.value = e instanceof Error ? e.message : t('common.notFound')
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
const { markSongsSynced } = syncSongsOnActivate(() => loadSong({ quiet: true }))

function toggleExtras() {
  extrasMenuOpen.value = !extrasMenuOpen.value
}

function pickExtra(kind: SongExtraKind) {
  // openExtra в том же жесте — proxy-focus; меню закрывает SongExtrasMenu
  songForm.value?.openExtra(kind)
}

function errorDetail(e: unknown): string {
  if (e instanceof Error && e.message) return e.message
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message
  }
  return t('common.saveFailed')
}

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
    toast.add({ severity: 'success', summary: t('common.saved'), life: 2000 })
    // replace: иначе view→edit→view и Back в TMA зацикливается
    await navigateTo(songViewTarget({ dropKey: keyOrCapoChanged }), { replace: true })
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('common.error'),
      detail: errorDetail(e),
      life: 5000,
    })
  } finally {
    busy.value = false
  }
}

function goToSong() {
  navigateAppBack()
}

useAppHeader(() => ({
  title: t('songs.editTitle'),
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

    <AppLoading v-if="loading" />
    <AppError v-else-if="error" :message="error" @retry="$router.go(0)" />
    <SongForm
      v-else
      ref="songForm"
      v-model="form"
      :busy="busy"
      :show-save="dirty"
      @submit="save"
    >
      <template #secondary>
        <button type="button" class="song-edit__open" @click="goToSong">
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
