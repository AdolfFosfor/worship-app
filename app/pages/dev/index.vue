<script setup lang="ts">
import type { DevAdminOverview } from '~~/shared/types/devAdmin'
import type { DevModeTab } from '~/composables/useDevMode'
import { getWithSession } from '~/utils/auth/accessToken'
import { httpErrorDetail } from '~/utils/errors'
import { icons } from '~/utils/icons'

const { t } = useAppLocale()
const { showError } = useAppToast()
const { enabled, tab } = useDevMode()

const overview = shallowRef<DevAdminOverview | null>(null)
const loading = ref(false)
const error = ref<string | null>(null)

const tabs = computed<{ value: DevModeTab; label: string }[]>(() => [
  { value: 'teams', label: t('devMode.teams') },
  { value: 'users', label: t('devMode.users') },
  { value: 'ui', label: 'UI Lab' },
])

async function load() {
  if (!enabled.value || loading.value) return
  loading.value = true
  error.value = null
  try {
    overview.value = await getWithSession<DevAdminOverview>('/api/dev/overview')
  } catch (e) {
    const detail = httpErrorDetail(e) || t('common.loadFailed')
    if (overview.value) showError(new Error(detail), 'common.loadFailed')
    else error.value = detail
  } finally {
    loading.value = false
  }
}

onMounted(load)
useAppPullRefresh(load)

useAppHeader(() => ({
  title: t('devMode.title'),
  subtitle: t('devMode.subtitle'),
}))
</script>

<template>
  <div v-if="enabled" class="app-page">
    <AppHeaderTrailing v-if="tab !== 'ui'">
      <button
        type="button"
        class="app-header-action"
        :class="{ 'dev-refresh--busy': loading }"
        :disabled="loading"
        :aria-label="t('devMode.refresh')"
        @click="load"
      >
        <AppIcon :name="icons.refresh" />
      </button>
    </AppHeaderTrailing>

    <AppSegmentedControl v-model="tab" :options="tabs" :aria-label="t('devMode.title')" />

    <div v-show="tab !== 'ui'">
      <DevAdmin
        v-if="overview"
        :overview="overview"
        :view="tab === 'users' ? 'users' : 'teams'"
        @open="tab = $event"
      />
      <AppError v-else-if="error" :message="error" @retry="load" />
      <SkeletonListRows v-else :rows="5" />
    </div>

    <DevUiLab v-if="tab === 'ui'" />
  </div>
</template>

<style scoped>
.dev-refresh--busy {
  opacity: 0.55;
  cursor: wait;
}
</style>
