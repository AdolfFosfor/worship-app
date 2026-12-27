<script setup lang="ts">
import { errorMessage } from '~/utils/errors'
import { daysFromLocalToday, formatIsoDate } from '~/utils/dates'
import { icons } from '~/utils/icons'
import type { AppActionMenuItem } from '~/components/AppActionMenu.vue'
import { setlistItemDisplayKey } from '~/utils/music/displayMode'

const workspace = useWorkspaceStore()
const { t, tCount, sessionTitle, locale } = useAppLocale()
const { getUpcoming, upcoming } = useSetlists()
const { syncOnActivate: syncSetlistsOnActivate } = useSetlistsRevision()
const { summary: pulseSummary, fetchSummary } = useRepertoirePulse()
const { syncOnActivate: syncRepertoireOnActivate } = useRepertoirePulseRevision()

const loading = ref(!upcoming.value)
const error = ref<string | null>(null)
const pulseLoading = ref(!pulseSummary.value)

const createMenuOpen = ref(false)
const createSetlistSheet = ref<{ open: () => void } | null>(null)

const createOptions = computed(() => {
  const options: AppActionMenuItem[] = []
  if (workspace.canEditSongs) {
    options.push({
      id: 'song',
      label: t('home.createSong'),
      icon: icons.music,
      run: () => navigateTo('/songs/new'),
    })
  }
  if (workspace.canEditSetlists) {
    options.push({
      id: 'setlist',
      label: t('home.createSetlist'),
      icon: icons.playlist,
      tone: 'var(--app-warn)',
      run: () => createSetlistSheet.value?.open(),
    })
  }
  return options
})

async function loadPulse(opts?: { quiet?: boolean }) {
  if (!opts?.quiet && !pulseSummary.value) pulseLoading.value = true
  try {
    await fetchSummary({ force: Boolean(opts?.quiet) || !pulseSummary.value })
    markRepertoireSynced()
  } catch {
    /* пульс не блокирует главную */
  } finally {
    pulseLoading.value = false
  }
}

async function load(opts?: { quiet?: boolean }) {
  if (!opts?.quiet && !upcoming.value) loading.value = true
  error.value = null
  try {
    await getUpcoming()
    markSetlistsSynced()
  } catch (e) {
    error.value = errorMessage(e, t('home.loadError'))
  } finally {
    loading.value = false
  }
}

const markSetlistsSynced = syncSetlistsOnActivate(() => load({ quiet: true }))
const markRepertoireSynced = syncRepertoireOnActivate(() => loadPulse({ quiet: true }))
useAppPullRefresh(async () => {
  await Promise.all([load({ quiet: true }), loadPulse({ quiet: true })])
})
onMounted(() => {
  void load()
  void loadPulse()
})

function relativeServiceLabel(iso: string): string | null {
  const days = daysFromLocalToday(iso)
  if (days == null || days < 0) return null
  if (days === 0) return t('dates.relative.today')
  if (days === 1) return t('dates.relative.tomorrow')
  if (days === 2) return t('dates.relative.dayAfterTomorrow')
  return tCount('dates.relative.inDays', days)
}

const upcomingRelative = computed(() =>
  upcoming.value ? relativeServiceLabel(upcoming.value.serviceDate) : null,
)

const { revealEditable } = useHeaderEditableTitle({
  title: () => workspace.workspace?.name ?? 'Worship',
  canEdit: () => workspace.canEditWorkspace,
  entityKey: () => workspace.workspace?.id ?? null,
})

</script>

<template>
  <div class="app-page">
    <AppEditableHeaderTitle
      :value="workspace.workspace?.name"
      :active="revealEditable"
      :label="t('home.editWorkspaceNameAria')"
      :save="workspace.updateWorkspaceName"
    />
    <AppHeaderTrailing>
      <button
        v-if="createOptions.length"
        type="button"
        class="app-header-action"
        :aria-label="t('common.create')"
        aria-haspopup="menu"
        @click="createMenuOpen = !createMenuOpen"
      >
        <AppIcon :name="icons.add" />
      </button>
    </AppHeaderTrailing>

    <AppActionMenu v-model:open="createMenuOpen" :label="t('common.create')" :items="createOptions" />

    <CreateSetlistSheet ref="createSetlistSheet" />

    <AppSection :title="t('home.sectionUpcoming')">
      <SkeletonHomeHero v-if="loading && !upcoming && !error" />
      <AppError v-else-if="error" :message="error" @retry="load" />
      <div v-else class="home-hero app-panel app-panel--accent">
        <template v-if="upcoming">
          <NuxtLink :to="`/setlists/${upcoming.id}`" class="home-hero__link app-press">
            <div class="home-hero__when">
              <AppPill>{{ formatIsoDate(upcoming.serviceDate, locale, 'short') }}</AppPill>
              <AppPill v-if="upcomingRelative" tone="soft">{{ upcomingRelative }}</AppPill>
            </div>
            <h3 class="home-hero__title">{{ sessionTitle(upcoming.title) }}</h3>
            <AppIcon :name="icons.chevronRight" class="home-hero__chevron" size="1.05rem" />
          </NuxtLink>
          <div
            v-if="upcoming.items.length"
            class="home-hero__songs app-chip-row"
            :aria-label="t('home.ariaSetlistSongs')"
          >
            <NuxtLink
              v-for="item in upcoming.items"
              :key="item.id"
              :to="{
                path: `/songs/${item.songId}`,
                query: {
                  key: setlistItemDisplayKey(item, workspace.baktishtStyle),
                  from: `/setlists/${upcoming.id}`,
                },
              }"
              class="home-hero__song-link"
            >
              <AppPill tone="soft">{{ item.song.title }}</AppPill>
            </NuxtLink>
          </div>
        </template>
        <div v-else class="home-hero__empty">
          <AppEmptyState
            :title="t('home.emptyUpcomingTitle')"
            :description="t('home.emptyUpcomingDesc')"
          >
            <template v-if="workspace.canEditSetlists" #action>
              <button type="button" class="app-cta" @click="createSetlistSheet?.open()">
                <AppIcon :name="icons.add" size="1.1rem" />
                {{ t('common.create') }}
              </button>
            </template>
          </AppEmptyState>
        </div>
      </div>
    </AppSection>

    <AppSection v-if="pulseSummary || pulseLoading">
      <SkeletonPulseCard v-if="pulseLoading && !pulseSummary" />
      <RepertoirePulseCard v-else-if="pulseSummary" :summary="pulseSummary" />
    </AppSection>
  </div>
</template>

<style scoped>
.home-hero {
  overflow: hidden;
}

.home-hero__link {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-2);
  padding: var(--app-space-5);
  padding-bottom: var(--app-space-3);
  padding-right: 2.5rem;
  text-decoration: none;
  color: inherit;
}

.home-hero__when {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  max-width: 100%;
}

.home-hero__title {
  margin: 0;
  font-size: var(--app-text-xl);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.2;
  color: var(--app-ink);
}

.home-hero__chevron {
  position: absolute;
  right: var(--app-page-inline);
  top: 50%;
  transform: translateY(-50%);
  color: var(--app-muted);
  opacity: 0.5;
}

.home-hero__songs {
  padding: 0 var(--app-space-5) var(--app-space-5);
}

.home-hero__song-link {
  display: inline-flex;
  max-width: 100%;
  text-decoration: none;
  color: inherit;
  cursor: pointer;
  border-radius: var(--app-control-radius);
  transition: opacity 200ms var(--app-ease);
}

@media (hover: hover) and (pointer: fine) {
  .home-hero__song-link:hover {
    opacity: 0.78;
  }
}

.home-hero__song-link:active {
  opacity: 0.65;
}

.home-hero__empty {
  padding: var(--app-space-2) 0;
}
</style>
