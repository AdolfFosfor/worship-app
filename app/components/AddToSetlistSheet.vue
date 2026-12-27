<script setup lang="ts">
/**
 * Пикер сет-листа — UI 1:1 с Daylo TaskProjectSheet
 * (карточки с gap + dashed «Новый …» снизу, без шапки).
 * alreadyIn — ближайшие сет-листы, где песня уже есть (без выбора).
 */
import type { Setlist } from '~~/shared/types'
import { formatIsoDate } from '~/utils/dates'
import { icons } from '~/utils/icons'

const props = defineProps<{
  /** Тональность, с которой песня попадёт в сет. */
  overrideKey?: string | null
}>()

const emit = defineEmits<{
  /** Пикер закрыт или не открылся. */
  closed: []
}>()

const { t, sessionTitle, locale } = useAppLocale()
const { listUpcomingSetlistsForSong, addSongToSetlist } = useSetlists()
const { showError, showSuccess } = useAppToast()

const open = ref(false)
const busy = ref(false)
const setlists = ref<Setlist[]>([])
const alreadyIn = ref<Setlist[]>([])
const createSheet = ref<{ open: () => void } | null>(null)
let songId: string | null = null
let loading = false

watch(open, (visible) => {
  if (!visible) emit('closed')
})

const alreadyInLabel = computed(() =>
  alreadyIn.value.length > 1
    ? t('songs.alreadyInUpcomingMany')
    : t('songs.alreadyInUpcoming'),
)

function formatSetlistDate(iso: string) {
  return formatIsoDate(iso, locale.value, 'short')
}

async function openFor(id: string) {
  if (loading) return
  songId = id
  loading = true
  try {
    const listed = await listUpcomingSetlistsForSong(id)
    setlists.value = listed.available
    alreadyIn.value = listed.alreadyIn
    open.value = true
  } catch (e) {
    songId = null
    emit('closed')
    showError(e, 'setlists.loadFailed')
  } finally {
    loading = false
  }
}

async function addTo(setlist: Setlist) {
  if (!songId || busy.value) return
  busy.value = true
  try {
    await addSongToSetlist(setlist.id, songId, props.overrideKey ?? null)
    open.value = false
    songId = null
    showSuccess(t('setlist.added', { title: sessionTitle(setlist.title) }), {
      detail: formatSetlistDate(setlist.serviceDate),
      life: 2500,
    })
  } catch (e) {
    if (!open.value) songId = null
    showError(e, 'common.addFailed')
  } finally {
    busy.value = false
  }
}

function onCreate() {
  if (busy.value) return
  open.value = false
  // После закрытия — в том же жесте клика держим soft KB через proxy.
  createSheet.value?.open()
}

defineExpose({ open: openFor })
</script>

<template>
  <AppTopSheet
    v-model:open="open"
    :aria-label="t('songs.addToSetlistDialog')"
    expanded
  >
    <div class="setlist-picker">
      <div
        v-if="setlists.length"
        class="setlist-picker__list"
        role="listbox"
        :aria-label="t('songs.addToSetlistDialog')"
      >
        <button
          v-for="(item, index) in setlists"
          :key="item.id"
          type="button"
          class="setlist-picker__item"
          role="option"
          :autofocus="index === 0"
          :disabled="busy"
          @click="addTo(item)"
        >
          <span class="setlist-picker__badge" aria-hidden="true">
            <AppIcon :name="icons.playlist" size="1rem" />
          </span>
          <span class="setlist-picker__text">
            <span class="setlist-picker__label">{{ sessionTitle(item.title) }}</span>
            <span class="setlist-picker__hint">{{ formatSetlistDate(item.serviceDate) }}</span>
          </span>
        </button>
      </div>

      <div v-if="alreadyIn.length" class="setlist-picker__already">
        <p class="setlist-picker__section">{{ alreadyInLabel }}</p>
        <div class="setlist-picker__list" role="list" :aria-label="alreadyInLabel">
          <div
            v-for="item in alreadyIn"
            :key="item.id"
            class="setlist-picker__item setlist-picker__item--locked"
            role="listitem"
          >
            <span class="setlist-picker__badge setlist-picker__badge--locked" aria-hidden="true">
              <AppIcon :name="icons.playlist" size="1rem" />
            </span>
            <span class="setlist-picker__text">
              <span class="setlist-picker__label">{{ sessionTitle(item.title) }}</span>
              <span class="setlist-picker__hint">
                {{ formatSetlistDate(item.serviceDate) }}
                ·
                {{ t('songs.alreadyInSetlistHint') }}
              </span>
            </span>
          </div>
        </div>
      </div>

      <p v-else-if="!setlists.length" class="setlist-picker__empty">
        {{ t('songs.noUpcomingHint') }}
      </p>

      <div class="setlist-picker__footer" role="presentation">
        <button
          type="button"
          class="setlist-picker__create"
          :disabled="busy"
          :autofocus="!setlists.length && !alreadyIn.length"
          @click="onCreate"
        >
          <span class="setlist-picker__badge setlist-picker__badge--create" aria-hidden="true">
            <AppIcon :name="icons.plus" size="1rem" />
          </span>
          <span class="setlist-picker__text">
            <span class="setlist-picker__label">{{ t('setlists.newTitle') }}</span>
          </span>
        </button>
      </div>
    </div>
  </AppTopSheet>

  <CreateSetlistSheet ref="createSheet" :navigate-on-create="false" @created="addTo" />
</template>

<style scoped>
/* Как Daylo TaskProjectSheet — карточки с gap, create dashed */
.setlist-picker {
  --setlist-tone: var(--app-accent-text);

  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.setlist-picker__list {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.setlist-picker__already {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.setlist-picker__section {
  margin: 0.15rem 0 0;
  padding: 0 0.15rem;
  font-size: var(--app-text-xs);
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--app-muted);
}

.setlist-picker__item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  min-height: 3.25rem;
  margin: 0;
  padding: 0.65rem 0.75rem;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-bg);
  color: var(--app-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease;
}

.setlist-picker__item--locked {
  cursor: default;
  opacity: 0.72;
  background: color-mix(in srgb, var(--app-muted) 6%, var(--app-bg));
}

.setlist-picker__footer {
  display: flex;
  flex-direction: column;
  margin-top: 0.35rem;
  padding-top: 0.65rem;
  border-top: var(--app-hairline) solid var(--app-border);
}

.setlist-picker__create {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 0.75rem;
  min-height: 2.85rem;
  margin: 0;
  padding: 0.55rem 0.75rem;
  border: var(--app-hairline) dashed color-mix(in srgb, var(--app-border) 85%, var(--app-muted));
  border-radius: var(--app-radius);
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease,
    color 0.14s ease;
}

.setlist-picker__create:hover {
  border-color: color-mix(in srgb, var(--app-muted) 45%, var(--app-border));
  color: var(--app-ink);
  background: color-mix(in srgb, var(--app-muted) 5%, transparent);
}

.setlist-picker__create .setlist-picker__label {
  font-weight: 550;
}

.setlist-picker__item:disabled,
.setlist-picker__create:disabled {
  opacity: 0.55;
  cursor: wait;
}

.setlist-picker__badge {
  display: inline-flex;
  width: 2rem;
  height: 2rem;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--setlist-tone) 16%, var(--app-surface));
  color: var(--setlist-tone);
}

.setlist-picker__badge--create {
  background: color-mix(in srgb, var(--app-muted) 10%, var(--app-surface));
  color: inherit;
}

.setlist-picker__badge--locked {
  background: color-mix(in srgb, var(--app-muted) 12%, var(--app-surface));
  color: var(--app-muted);
}

.setlist-picker__text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.1rem;
}

.setlist-picker__label {
  min-width: 0;
  font-size: var(--app-text-sm);
  font-weight: 650;
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.setlist-picker__hint {
  font-size: var(--app-text-xs);
  font-weight: 500;
  color: var(--app-muted);
}

.setlist-picker__empty {
  margin: 0;
  padding: 0.35rem 0.15rem 0.15rem;
  font-size: var(--app-text-sm);
  font-weight: 500;
  line-height: 1.35;
  color: var(--app-muted);
}
</style>
