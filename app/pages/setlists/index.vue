<script setup lang="ts">
import type { Setlist } from '~~/shared/types'
import { groupByMonth, type MonthGroup } from '~/utils/dates'
import { icons } from '~/utils/icons'

const route = useRoute()
const workspace = useWorkspaceStore()
const { t, tCount, locale } = useAppLocale()
const {
  setlists,
  loading,
  error,
  fetchSetlists,
  getUpcoming,
  upcoming,
  deleteSetlist,
} = useSetlists()
const { syncOnActivate: syncSetlistsOnActivate } = useSetlistsRevision()
const { showError } = useAppToast()
const { requireDanger } = useAppConfirm()
const swipeHoldId = ref<string | null>(null)

/** Пока нет кэша — не показываем пустой список. */
const pageReady = ref(Boolean(setlists.value.length || upcoming.value))
const createOpen = ref(false)
const createSheet = ref<{ open: () => void } | null>(null)

function openCreate() {
  createSheet.value?.open()
}

function consumeCreateQuery() {
  if (route.query.create == null) return
  if (workspace.canEditSetlists) createOpen.value = true
  void navigateTo({ path: '/setlists', query: {} }, { replace: true })
}

const monthGroups = computed(() =>
  groupByMonth(
    setlists.value.slice().sort((a, b) => b.serviceDate.localeCompare(a.serviceDate)),
    locale.value,
  ),
)

const {
  limit: setlistsRevealLimit,
  hasMore: setlistsHasMore,
  sentinel: setlistsRevealSentinel,
} = useShellRevealWindow(() => setlists.value.length, 60)

/** Показываем месяцы/строки порциями — панель месяца остаётся целой. */
const visibleMonthGroups = computed(() => {
  let left = setlistsRevealLimit.value
  const out: MonthGroup<Setlist>[] = []
  for (const group of monthGroups.value) {
    if (left <= 0) break
    const items = group.items.slice(0, left)
    left -= items.length
    out.push({ ...group, items })
  }
  return out
})

async function load(opts?: { quiet?: boolean }) {
  if (!opts?.quiet && !setlists.value.length) {
    pageReady.value = false
  }
  try {
    await Promise.all([
      fetchSetlists({ quiet: opts?.quiet }),
      getUpcoming(),
    ])
    markSetlistsSynced()
  } catch {
    /* ошибка уже в composable */
  } finally {
    pageReady.value = true
  }
}

const markSetlistsSynced = syncSetlistsOnActivate(() => load({ quiet: true }))
useAppPullRefresh(() => load({ quiet: true }))

onMounted(() => {
  void load()
  consumeCreateQuery()
})

watch(() => route.query.create, consumeCreateQuery)

function confirmDeleteSetlist(item: Setlist) {
  if (!workspace.canEditSetlists) return
  swipeHoldId.value = item.id
  requireDanger({
    title: t('setlist.deleteConfirmTitle'),
    message: t('setlist.deleteConfirmMessage'),
    accept: async () => {
      try {
        await deleteSetlist(item.id)
        if (upcoming.value?.id === item.id) {
          await getUpcoming()
        }
      } catch (e) {
        showError(e, 'common.deleteFailed')
      }
    },
    onHide: () => {
      if (swipeHoldId.value === item.id) swipeHoldId.value = null
    },
  })
}

useAppHeader(() => ({
  title: t('setlists.title'),
}))
</script>

<template>
  <div class="app-page">
    <AppHeaderTrailing>
      <button
        v-if="workspace.canEditSetlists"
        key="create"
        type="button"
        class="app-header-action"
        :aria-label="t('setlists.ariaCreate')"
        @click="openCreate"
      >
        <AppIcon :name="icons.add" />
      </button>
    </AppHeaderTrailing>

    <CreateSetlistSheet ref="createSheet" v-model:open="createOpen" />

    <template v-if="!pageReady || (loading && !setlists.length)">
      <section class="app-section setlists-group">
        <AppSkeleton variant="line" width="5.5rem" height="0.7rem" class="setlists-sk-label" />
        <SkeletonListRows :rows="5" with-date />
      </section>
    </template>
    <AppError v-else-if="error" :message="error" @retry="load" />
    <AppEmptyState
      v-else-if="!setlists.length"
      :title="t('setlists.emptyTitle')"
      :description="t('setlists.emptyDesc')"
    >
      <template v-if="workspace.canEditSetlists" #action>
        <button type="button" class="app-cta" @click="openCreate">
          <AppIcon :name="icons.add" size="1.1rem" />
          {{ t('common.create') }}
        </button>
      </template>
    </AppEmptyState>

    <template v-else>
      <section
        v-for="group in visibleMonthGroups"
        :key="group.key"
        class="app-section setlists-group"
      >
        <h2 class="setlists-group__title">{{ group.label }}</h2>
        <div class="setlists-month app-list-cards">
          <SwipeDeleteRow
            v-for="item in group.items"
            :key="item.id"
            :disabled="!workspace.canEditSetlists"
            :held="swipeHoldId === item.id"
            @end="confirmDeleteSetlist(item)"
          >
            <SetlistRow
              :to="`/setlists/${item.id}`"
              :title="item.title"
              :service-date="item.serviceDate"
              :draft="item.status === 'draft'"
              :meta="tCount('setlists.songsCount', Math.max(0, item.itemCount ?? 0))"
            />
          </SwipeDeleteRow>
        </div>
      </section>
      <div
        v-if="setlistsHasMore"
        ref="setlistsRevealSentinel"
        class="app-reveal-sentinel"
        aria-hidden="true"
      />
    </template>
  </div>
</template>

<style scoped>
.setlists-group {
  /* липкий месяц — всегда видна дата-контекст */
  --setlists-sticky-title: 1.85rem;
}

.setlists-group__title {
  position: sticky;
  top: 0;
  z-index: 3;
  margin: 0;
  padding: 0.35rem var(--app-space-1);
  min-height: var(--setlists-sticky-title);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  font-size: var(--app-text-sm);
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--app-section-header);
  background: color-mix(in srgb, var(--app-bg) 92%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

/* Отступ под липкий месяц, чтобы строки не прятались */
.setlists-month.app-list-cards > :deep(.swipe-delete) {
  scroll-margin-top: var(--setlists-sticky-title);
}

.setlists-sk-label {
  margin-inline: var(--app-space-1);
}
</style>
