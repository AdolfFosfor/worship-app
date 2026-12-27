<script setup lang="ts">
import { errorMessage, httpErrorDetail, httpErrorStatus } from '~/utils/errors'
import Sortable from 'sortablejs'
import type { SetlistItemWithSong, SetlistWithItems, Song } from '~~/shared/types'
import { canonicalizeSessionTitle } from '~~/shared/i18n/messages'
import { formatIsoDate, localDayKey, parseIsoDay } from '~/utils/dates'
import { icons } from '~/utils/icons'
import {
  setlistItemDisplayKey,
  setlistItemOverrideKey,
  songDisplayKey,
  songDisplaySoundingKey,
  songMetaLine,
} from '~/utils/music/displayMode'
import { formatKeyDisplay } from '~/utils/music/keys'

const route = useRoute()
const workspace = useWorkspaceStore()
const { t, sessionTitle, locale } = useAppLocale()
const {
  getSetlist,
  updateSetlist,
  publishSetlist,
  resendSetlistNotify,
  addSongToSetlist,
  removeItem,
  reorderItems,
  upcoming,
} = useSetlists()
const { syncOnActivate: syncSetlistsOnActivate } = useSetlistsRevision()
const { fetchSongs, songs } = useSongs()
const { notify, showError, showSuccess } = useAppToast()
const { requireDanger, requireConfirm } = useAppConfirm()
const haptics = useHaptics()
const swipeHoldId = ref<string | null>(null)

const id = computed(() => String(route.params.id))
const { peekSetlist } = useSetlistCache()
const setlist = ref<SetlistWithItems | null>(peekSetlist(id.value))
const loading = ref(!setlist.value)
const error = ref<string | null>(null)
const pickerVisible = ref(false)
const pickerListEl = ref<HTMLElement | null>(null)
const pickerFadeClass = useFlowScrollFade(pickerListEl)
const pickerQuery = ref('')
const busy = ref(false)
const publishing = ref(false)
const resending = ref(false)
const listEl = ref<HTMLElement | null>(null)
const sorting = ref(false)
const isDraft = computed(() => setlist.value?.status === 'draft')
const canPublish = computed(() => workspace.canEditSetlists && isDraft.value)
const canResendNotify = computed(
  () => import.meta.dev && workspace.canEditSetlists && Boolean(setlist.value),
)
const actionsLocked = computed(() => busy.value || publishing.value || resending.value)

/** Long-press → визуальный «набор» + freeze скролла, затем Sortable drag */
const DRAG_DELAY_MS = 400
const SCROLL_FREEZE_MS = 70
const ARM_CANCEL_PX = 10

let sortable: Sortable | null = null
let armEl: HTMLElement | null = null
let armPointerId: number | null = null
let armOriginX = 0
let armOriginY = 0
let freezeTimer: ReturnType<typeof setTimeout> | null = null
let scrollFrozen = false
let suppressClick = false

function onFreezeTouchMove(event: TouchEvent) {
  if (!scrollFrozen && !sorting.value) return
  event.preventDefault()
}

function freezePageScroll() {
  if (scrollFrozen || !import.meta.client) return
  scrollFrozen = true
  document.addEventListener('touchmove', onFreezeTouchMove, { passive: false })
  document.documentElement.classList.add('setlist-drag-freeze')
}

function unfreezePageScroll() {
  if (!import.meta.client) return
  scrollFrozen = false
  document.removeEventListener('touchmove', onFreezeTouchMove)
  document.documentElement.classList.remove('setlist-drag-freeze')
}

function clearFreezeTimer() {
  if (freezeTimer == null) return
  clearTimeout(freezeTimer)
  freezeTimer = null
}

function clearArming() {
  clearFreezeTimer()
  if (armEl) {
    armEl.classList.remove('setlist-item--arming')
    armEl = null
  }
  armPointerId = null
  if (!sorting.value) unfreezePageScroll()
}

function onListPointerDown(event: PointerEvent) {
  if (event.button !== 0 || !workspace.canEditSetlists || sorting.value) return
  const item = (event.target as HTMLElement | null)?.closest?.('.setlist-item')
  if (!(item instanceof HTMLElement) || !listEl.value?.contains(item)) return

  clearArming()
  armEl = item
  armPointerId = event.pointerId
  armOriginX = event.clientX
  armOriginY = event.clientY
  item.classList.add('setlist-item--arming')

  freezeTimer = setTimeout(() => {
    freezeTimer = null
    if (armEl) freezePageScroll()
  }, SCROLL_FREEZE_MS)
}

function onListPointerMove(event: PointerEvent) {
  if (armPointerId == null || event.pointerId !== armPointerId || !armEl) return
  const dx = event.clientX - armOriginX
  const dy = event.clientY - armOriginY
  if (Math.hypot(dx, dy) <= ARM_CANCEL_PX) return
  clearArming()
}

function onListPointerUp(event: PointerEvent) {
  if (armPointerId == null || event.pointerId !== armPointerId) return
  if (!sorting.value) clearArming()
  else {
    armPointerId = null
    clearFreezeTimer()
  }
}

function onListClickCapture(event: MouseEvent) {
  if (!suppressClick) return
  event.preventDefault()
  event.stopPropagation()
  suppressClick = false
}

async function load(opts?: { quiet?: boolean }) {
  await ensureOfflineCache()
  const cached = peekSetlist(id.value)
  if (cached) {
    setlist.value = cached
    loading.value = false
  } else if (!opts?.quiet) {
    loading.value = true
  }
  error.value = null
  try {
    // Always revalidate — status (draft/published) can change on the server
    // while a stale cache still shows «Опубликовать».
    setlist.value = await getSetlist(id.value, { force: true })
    markSetlistsSynced()
  } catch (e) {
    if (!setlist.value) error.value = errorMessage(e, t('common.notFound'))
  } finally {
    loading.value = false
  }
}

const markSetlistsSynced = syncSetlistsOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))
onMounted(() => {
  void load()
})

function effectiveKey(item: SetlistItemWithSong) {
  return setlistItemDisplayKey(item, workspace.baktishtStyle)
}

function songMetaLabel(item: SetlistItemWithSong) {
  const plain = workspace.baktishtStyle
  const key = setlistItemOverrideKey(item, plain) ?? songDisplaySoundingKey(item.song, plain)
  return songMetaLine(item.song, key)
}

const canEditMeta = computed(() => workspace.canEditSetlists)
const titleRef = ref<{ blur: () => void } | null>(null)
const dateOpen = ref(false)
const dateDraft = ref<Date | null>(null)
const datePicker = ref<{ $el?: HTMLElement } | null>(null)
const metaBusy = ref(false)

watch(
  () => setlist.value?.serviceDate,
  (next) => {
    if (!next || dateOpen.value) return
    dateDraft.value = parseIsoDay(next)
  },
)

async function updateMeta(patch: Partial<Pick<SetlistWithItems, 'title' | 'serviceDate'>>) {
  const prev = setlist.value
  if (!prev) return
  metaBusy.value = true
  const next = { ...prev, ...patch }
  setlist.value = next
  try {
    await updateSetlist(next.id, { title: next.title, serviceDate: next.serviceDate })
  } catch (e) {
    setlist.value = { ...setlist.value, title: prev.title, serviceDate: prev.serviceDate }
    throw e
  } finally {
    metaBusy.value = false
  }
}

function openDatePanel() {
  if (!canEditMeta.value || !setlist.value || metaBusy.value) return
  titleRef.value?.blur()
  dateDraft.value = parseIsoDay(setlist.value.serviceDate)
  void nextTick(() => {
    const root = datePicker.value?.$el as HTMLElement | undefined
    const trigger =
      root?.querySelector?.('button.p-datepicker-dropdown') ??
      root?.querySelector?.('input')
    if (trigger instanceof HTMLElement) trigger.click()
  })
}

function onDateHide() {
  dateOpen.value = false
  if (setlist.value) dateDraft.value = parseIsoDay(setlist.value.serviceDate)
}

async function commitDate(value?: Date | Date[] | null) {
  if (!setlist.value || metaBusy.value) return
  const picked = Array.isArray(value) ? value[0] : (value ?? dateDraft.value)
  if (!(picked instanceof Date) || Number.isNaN(picked.getTime())) return

  const next = localDayKey(picked)
  if (next === setlist.value.serviceDate) return

  try {
    await updateMeta({ serviceDate: next })
  } catch (e) {
    dateDraft.value = parseIsoDay(setlist.value.serviceDate)
    showError(e, 'common.saveFailed')
  }
}

async function openPicker() {
  pickerQuery.value = ''
  await fetchSongs()
  pickerVisible.value = true
}

async function pickSong(song: Song) {
  busy.value = true
  try {
    const item = await addSongToSetlist(id.value, song.id)
    if (setlist.value) {
      setlist.value = {
        ...setlist.value,
        items: [...setlist.value.items, item],
      }
    }
    pickerVisible.value = false
    haptics.success()
  } catch (e) {
    showError(e, 'common.addFailed')
  } finally {
    busy.value = false
  }
}

async function persistOrder(orderedIds: string[]) {
  if (!setlist.value) return
  const byId = new Map(setlist.value.items.map((item) => [item.id, item]))
  const next = orderedIds
    .map((itemId, index) => {
      const item = byId.get(itemId)
      return item ? { ...item, position: index } : null
    })
    .filter((item): item is SetlistItemWithSong => Boolean(item))
  if (next.length !== setlist.value.items.length) return

  const updated = { ...setlist.value, items: next }
  setlist.value = updated
  warmSetlistSession(updated)
  if (upcoming.value?.id === updated.id) upcoming.value = updated
  try {
    await reorderItems(id.value, orderedIds)
  } catch (e) {
    showError(e, 'setlist.reorderFailed')
    await load({ quiet: true })
  }
}

function destroySortable() {
  clearArming()
  sorting.value = false
  unfreezePageScroll()
  sortable?.destroy()
  sortable = null
}

function setupSortable() {
  destroySortable()
  if (!listEl.value || !workspace.canEditSetlists) return
  if (!setlist.value?.items.length) return

  sortable = Sortable.create(listEl.value, {
    animation: 200,
    direction: 'vertical',
    draggable: '.setlist-item',
    ghostClass: 'setlist-item--ghost',
    chosenClass: 'setlist-item--chosen',
    dragClass: 'setlist-item--drag',
    forceFallback: true,
    fallbackOnBody: true,
    fallbackClass: 'setlist-item--fallback',
    /** Long-press всей карточки (мышь и тач) — иначе мышь крадёт свайп */
    delay: DRAG_DELAY_MS,
    delayOnTouchOnly: false,
    /**
     * После freeze скролла порог можно держать умеренным:
     * горизонтальный свайп всё ещё отменяет delay до freeze.
     */
    touchStartThreshold: 10,
    fallbackTolerance: 12,
    scroll: true,
    bubbleScroll: true,
    scrollSensitivity: 48,
    scrollSpeed: 14,
    forceAutoScrollFallback: true,
    onChoose: () => {
      haptics.grab()
    },
    onStart: () => {
      sorting.value = true
      suppressClick = true
      freezePageScroll()
      clearArming()
    },
    onChange: () => {
      haptics.tick()
    },
    onEnd: (evt) => {
      sorting.value = false
      clearArming()
      suppressClick = true
      window.setTimeout(() => {
        suppressClick = false
      }, 320)
      if (evt.oldIndex == null || evt.newIndex == null || evt.oldIndex === evt.newIndex || !setlist.value) {
        haptics.impact('soft')
        return
      }
      haptics.drop()
      const orderedIds = Array.from(
        listEl.value?.querySelectorAll<HTMLElement>('.setlist-item') ?? [],
      )
        .map((el) => el.dataset.itemId)
        .filter((itemId): itemId is string => Boolean(itemId))
      void persistOrder(orderedIds)
    },
  })
}

watch(
  [
    listEl,
    // Membership only — ignore DnD order so we don't destroy Sortable mid-drag.
    () => setlist.value?.items.map((i) => i.id).sort().join(',') ?? '',
    () => workspace.canEditSetlists,
  ],
  async () => {
    await nextTick()
    setupSortable()
  },
)

onBeforeUnmount(destroySortable)

async function doRemove(item: SetlistItemWithSong) {
  try {
    await removeItem(item.id)
    if (setlist.value) {
      setlist.value = {
        ...setlist.value,
        items: setlist.value.items.filter((i) => i.id !== item.id),
      }
    }
  } catch (e) {
    showError(e, 'common.deleteFailed')
  }
}

function confirmRemove(item: SetlistItemWithSong) {
  swipeHoldId.value = item.id
  requireDanger({
    title: t('setlist.removeSongConfirmTitle'),
    message: t('setlist.removeSongConfirmMessage', { title: item.song.title }),
    acceptLabel: t('setlist.ariaRemove'),
    accept: () => doRemove(item),
    onHide: () => {
      if (swipeHoldId.value === item.id) swipeHoldId.value = null
    },
  })
}

function showNotifyError(summaryKey: string, e: unknown) {
  const detail = httpErrorStatus(e) === 401
    ? t('setlist.publishAuthRequired')
    : httpErrorDetail(e) || undefined
  notify('error', t(summaryKey), detail, 5000)
}

async function doPublish() {
  if (!setlist.value || publishing.value) return
  publishing.value = true
  try {
    const updated = { ...setlist.value, ...(await publishSetlist(setlist.value.id)) }
    setlist.value = updated
    warmSetlistSession(updated)
    showSuccess(t('setlist.published'), { life: 2200 })
  } catch (e) {
    showNotifyError('setlist.publishFailed', e)
  } finally {
    publishing.value = false
  }
}

function confirmPublish() {
  if (!canPublish.value) return
  requireConfirm({
    title: t('setlist.publishConfirmTitle'),
    message: t('setlist.publishConfirmMessage'),
    acceptLabel: t('setlist.publishConfirmAccept'),
    accept: doPublish,
  })
}

async function doResendNotify() {
  if (!setlist.value || !canResendNotify.value || resending.value) return
  resending.value = true
  try {
    const result = await resendSetlistNotify(setlist.value.id)
    showSuccess(t('setlist.resendNotifyDone'), {
      detail: `${result.notified}/${result.notified + result.failed}`,
      life: 2200,
    })
  } catch (e) {
    showNotifyError('setlist.resendNotifyFailed', e)
  } finally {
    resending.value = false
  }
}

const availableSongs = computed(() => {
  const used = new Set(setlist.value?.items.map((i) => i.songId) ?? [])
  return songs.value.filter((s) => !used.has(s.id))
})

const filteredPickerSongs = computed(() => {
  const q = pickerQuery.value.trim().toLocaleLowerCase()
  if (!q) return availableSongs.value
  return availableSongs.value.filter(
    (s) =>
      s.title.toLocaleLowerCase().includes(q) ||
      songDisplayKey(s, workspace.baktishtStyle).toLocaleLowerCase().includes(q),
  )
})

const { revealEditable } = useHeaderEditableTitle({
  title: () => (setlist.value ? sessionTitle(setlist.value.title) : ''),
  canEdit: canEditMeta,
  entityKey: () => setlist.value?.id,
  customSubtitle: () => Boolean(setlist.value),
})
</script>

<template>
  <div class="app-page">
    <AppLoading v-if="loading" />
    <AppError v-else-if="error" :message="error" @retry="load" />
    <template v-else-if="setlist">
      <AppEditableHeaderTitle
        ref="titleRef"
        :value="setlist.title"
        :active="revealEditable"
        :label="t('setlist.editTitleAria')"
        :busy="metaBusy"
        :normalize="canonicalizeSessionTitle"
        :display="sessionTitle"
        :save="(title) => updateMeta({ title })"
      />
      <AppHeaderTrailing>
        <button
          v-if="workspace.canEditSetlists"
          key="add-song"
          type="button"
          class="app-header-action"
          :aria-label="t('setlist.addSong')"
          :disabled="actionsLocked"
          @click="openPicker"
        >
          <AppIcon :name="icons.add" />
        </button>
      </AppHeaderTrailing>

      <AppHeaderPortal target="subtitle">
        <div
          class="setlist-header__date-wrap"
          :class="{
            'is-editable': canEditMeta,
            'is-open': dateOpen,
          }"
        >
          <button
            v-if="canEditMeta"
            type="button"
            class="setlist-header__subtitle"
            :aria-label="t('setlist.editDateAria')"
            :aria-expanded="dateOpen"
            @click="openDatePanel"
          >
            {{ formatIsoDate(setlist.serviceDate, locale, 'long') }}
          </button>
          <p v-else class="setlist-header__subtitle">{{ formatIsoDate(setlist.serviceDate, locale, 'long') }}</p>
          <span
            v-if="isDraft"
            class="setlist-header__draft"
          >
            {{ t('setlists.draftBadge') }}
          </span>
          <DatePicker
            v-if="canEditMeta"
            ref="datePicker"
            v-model="dateDraft"
            class="setlist-header__date-ghost"
            :manual-input="false"
            append-to=".app-shell"
            tabindex="-1"
            aria-hidden="true"
            @show="dateOpen = true"
            @hide="onDateHide"
            @date-select="commitDate"
          />
        </div>
      </AppHeaderPortal>

      <AppEmptyState
        v-if="!setlist.items.length"
        :title="t('setlist.emptySongsTitle')"
        :description="t('setlist.emptySongsDesc')"
      />

      <div
        v-else
        ref="listEl"
        class="setlist-items app-list-cards"
        :class="{ 'setlist-items--sorting': sorting }"
        @pointerdown="onListPointerDown"
        @pointermove="onListPointerMove"
        @pointerup="onListPointerUp"
        @pointercancel="onListPointerUp"
        @click.capture="onListClickCapture"
      >
        <article
          v-for="(item, index) in setlist.items"
          :key="item.id"
          class="setlist-item"
          :data-item-id="item.id"
        >
          <SwipeDeleteRow
            :disabled="!workspace.canEditSetlists || sorting"
            :held="swipeHoldId === item.id"
            @end="confirmRemove(item)"
          >
            <NuxtLink
              :to="{
                path: `/songs/${item.songId}`,
                query: { key: effectiveKey(item), from: `/setlists/${id}` },
              }"
              class="setlist-item__row"
              draggable="false"
            >
              <span class="setlist-item__pos">{{ index + 1 }}</span>
              <span class="setlist-item__title">{{ item.song.title }}</span>
              <span class="setlist-item__meta" aria-hidden="true">{{ songMetaLabel(item) }}</span>
            </NuxtLink>
          </SwipeDeleteRow>
        </article>
      </div>

      <SetlistParticipationBlock :setlist-id="setlist.id" />

      <div
        v-if="canPublish || canResendNotify"
        class="setlist-footer"
      >
        <button
          v-if="canPublish"
          type="button"
          class="app-cta setlist-footer__cta"
          :disabled="actionsLocked"
          @click="confirmPublish"
        >
          {{ t('setlist.publish') }}
        </button>
        <button
          v-if="canResendNotify"
          type="button"
          class="app-cta app-cta--ghost setlist-footer__cta"
          :disabled="actionsLocked"
          :aria-label="t('setlist.resendNotify')"
          @click="doResendNotify"
        >
          {{ t('setlist.resendNotify') }}
        </button>
      </div>
    </template>

    <AppTopSheet
      v-model:open="pickerVisible"
      :aria-label="t('songs.library')"
      expanded
      @after-leave="pickerQuery = ''"
    >
      <div class="setlist-picker">
        <AppSearchInput v-model="pickerQuery" inset :placeholder="t('songs.searchPlaceholder')" />

        <AppEmptyState
          v-if="!availableSongs.length"
          compact
          :title="t('setlist.pickerEmpty')"
        />
        <AppEmptyState
          v-else-if="!filteredPickerSongs.length"
          compact
          :title="t('setlist.pickerNoResults')"
        />
        <div v-else :class="pickerFadeClass">
        <div ref="pickerListEl" class="setlist-picker__list">
          <div class="app-list-cards">
            <button
              v-for="song in filteredPickerSongs"
              :key="song.id"
              type="button"
              class="picker-row"
              @click="pickSong(song)"
            >
              <span>{{ song.title }}</span>
              <span class="picker-row__key">{{ formatKeyDisplay(songDisplayKey(song, workspace.baktishtStyle)) }}</span>
            </button>
          </div>
        </div>
        </div>
      </div>
    </AppTopSheet>
  </div>
</template>

<style scoped>
.setlist-footer {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  margin-top: auto;
  padding-top: var(--app-space-4);
}

.setlist-footer__cta {
  width: 100%;
}

.setlist-footer__cta:disabled {
  opacity: 0.65;
  cursor: wait;
}

.setlist-items {
  --setlist-arm-ms: 400ms;
}

.setlist-items--sorting {
  cursor: grabbing;
}

.setlist-item {
  position: relative;
  touch-action: manipulation;
}

.setlist-item :deep(.swipe-delete) {
  border-radius: inherit;
  background: transparent;
}

.setlist-item--ghost {
  opacity: 0.28;
}

.setlist-item--chosen {
  z-index: 5;
}

.setlist-item--arming {
  z-index: 4;
}

.setlist-item--arming .setlist-item__row {
  position: relative;
  z-index: 1;
  border-radius: var(--app-radius);
  background: var(--app-surface);
  transform-origin: center center;
  animation: setlist-item-arm var(--setlist-arm-ms) cubic-bezier(0.22, 1, 0.36, 1) forwards;
  will-change: transform, box-shadow;
}

.setlist-item--drag,
.setlist-item--fallback {
  opacity: 0.98;
  cursor: grabbing;
}

/* Клон под курсором: скругление как у arming, не квадратный swipe-shell.
   Без transform — Sortable двигает fallback через translate. */
.setlist-item--fallback {
  overflow: hidden;
  border-radius: var(--app-radius);
  background: transparent;
  box-shadow: none;
}

.setlist-item--fallback :deep(.swipe-delete),
.setlist-item--fallback :deep(.swipe-delete__content) {
  overflow: hidden;
  border-radius: var(--app-radius);
  background: var(--app-surface);
  box-shadow:
    0 10px 28px color-mix(in srgb, #000 16%, transparent),
    0 2px 6px color-mix(in srgb, #000 8%, transparent);
}

.setlist-item--fallback :deep(.swipe-delete__panel) {
  display: none;
}

.setlist-item__row {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  min-height: 3.5rem;
  padding: 0.7rem var(--app-page-inline);
  color: inherit;
  text-decoration: none;
  transition:
    transform 180ms var(--app-ease),
    box-shadow 180ms var(--app-ease);
}

@keyframes setlist-item-arm {
  from {
    transform: scale(1);
    box-shadow: 0 0 0 transparent;
  }

  to {
    transform: scale(1.045);
    box-shadow:
      0 10px 28px color-mix(in srgb, #000 16%, transparent),
      0 2px 6px color-mix(in srgb, #000 8%, transparent);
  }
}

.setlist-item__pos {
  flex-shrink: 0;
  width: 1.15rem;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
  font-weight: 650;
  font-size: var(--app-text-sm);
}

.setlist-item__title {
  min-width: 0;
  flex: 1;
  font-weight: 650;
  letter-spacing: -0.015em;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.setlist-item__meta {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 1.5rem;
  padding: 0 0.55rem;
  border-radius: var(--app-control-radius);
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
  font-size: var(--app-text-xs);
  font-weight: 700;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.setlist-picker {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  min-height: 0;
  height: 100%;
}

.setlist-picker__list {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.picker-row {
  position: relative;
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
  min-height: 3.25rem;
  padding: var(--app-space-3) var(--app-page-inline);
  border: 0;
  background: transparent;
  color: var(--app-ink);
  font: inherit;
  font-weight: 600;
  letter-spacing: -0.01em;
  text-align: left;
  cursor: pointer;
}

.picker-row:not(:last-child)::after {
  content: '';
  position: absolute;
  left: var(--app-page-inline);
  right: 0;
  bottom: 0;
  height: var(--app-hairline);
  background: var(--app-border);
}

.picker-row__key {
  display: inline-flex;
  align-items: center;
  min-height: 1.35rem;
  padding: 0 0.5rem;
  border-radius: var(--app-control-radius);
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
  font-size: var(--app-text-xs);
  font-weight: 700;
}

.setlist-header__date-wrap {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 0.5rem;
  margin-top: 0.15rem;
  width: fit-content;
  max-width: 100%;
}

.setlist-header__draft {
  flex-shrink: 0;
  padding: 0.12rem 0.4rem;
  border-radius: var(--app-control-radius);
  background: color-mix(in srgb, var(--app-muted) 18%, transparent);
  color: var(--app-muted);
  font-size: 0.62rem;
  font-weight: 700;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.setlist-header__subtitle {
  display: block;
  width: fit-content;
  max-width: 100%;
  margin: 0;
  padding: 0.1rem 0;
  border: 0;
  background: transparent;
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 500;
  line-height: 1.3;
  text-align: left;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: 0.25rem;
  box-shadow: inset 0 -1.5px 0 transparent;
  transition:
    color 160ms var(--app-ease),
    box-shadow 160ms var(--app-ease),
    opacity 120ms var(--app-ease);
}

.setlist-header__date-wrap.is-editable .setlist-header__subtitle {
  cursor: pointer;
}

.setlist-header__date-wrap.is-editable .setlist-header__subtitle:active {
  opacity: 0.7;
}

.setlist-header__date-wrap.is-open .setlist-header__subtitle {
  color: var(--app-accent-text);
  box-shadow: inset 0 -1.5px 0 var(--app-accent);
}

/* Скрытый DatePicker — только для панели, текст даты не прыгает */
.setlist-header__date-ghost {
  position: absolute;
  left: 0;
  top: 100%;
  width: 1px;
  height: 1px;
  margin: 0;
  padding: 0;
  overflow: hidden;
  opacity: 0;
  pointer-events: none;
}
</style>

<style>
/* Глобально: во время long-press / drag не даём странице скроллиться пальцем */
html.setlist-drag-freeze,
html.setlist-drag-freeze body {
  overscroll-behavior: none;
  user-select: none;
  -webkit-user-select: none;
}

html.setlist-drag-freeze .app-shell__content {
  overscroll-behavior: none;
}
</style>
