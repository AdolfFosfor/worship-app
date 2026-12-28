<script setup lang="ts">
import type { AppActionMenuItem } from '~/components/AppActionMenu.vue'
import { icons } from '~/utils/icons'

const auth = useAuthStore()
const workspace = useWorkspaceStore()
const telegram = useTelegramApp()
const { showError, showSuccess } = useAppToast()
const { requireDanger } = useAppConfirm()
const { t } = useAppLocale()
const { viewOnly } = useOfflineMode()
const { memberRole } = useMemberLabels()
const { enabled: devMode } = useDevMode()

const actionsMenuOpen = ref(false)

const unlinkedLabel = computed(() => t('account.unlinked'))

const emailLabel = computed(() => {
  if (!auth.user) return '—'
  if (auth.user.pendingEmail) {
    return `${auth.user.pendingEmail} ${t('account.emailPendingSuffix')}`
  }
  if (auth.user.hasRealEmail && auth.user.email) return auth.user.email
  return unlinkedLabel.value
})

const telegramLabel = computed(() => {
  if (!auth.user?.telegramId) return unlinkedLabel.value
  if (auth.user.username) return `@${auth.user.username}`
  return `ID ${auth.user.telegramId}`
})

const rolePill = computed(() => (workspace.membership ? memberRole(workspace.membership) : null))

const teamSubtitle = computed(() => {
  if (!workspace.workspace || !rolePill.value) return t('account.noTeam')
  return `${workspace.workspace.name} · ${rolePill.value}`
})

const photoUrl = computed(() => auth.user?.photoUrl || telegram.user.value?.photo_url || null)

function confirmLeaveTeam() {
  const name = workspace.workspace?.name ?? t('account.team')
  requireDanger({
    title: t('account.leaveTeamConfirmTitle', { name }),
    message: t('account.leaveTeamConfirmMessage'),
    acceptLabel: t('account.leaveTeamAccept'),
    accept: async () => {
      try {
        const result = await workspace.leaveWorkspace()
        showSuccess(t('common.done'), { detail: result.hasWorkspace ? t('account.switchedTeam') : t('account.leftTeam'), life: 2500 })
        await navigateTo(result.hasWorkspace ? '/' : '/onboarding')
      } catch (e) {
        showError(e, 'common.error', 'account.team')
      }
    },
  })
}

function confirmSignOut() {
  requireDanger({
    title: t('account.signOutConfirmTitle'),
    message: t('account.signOutConfirmMessage'),
    acceptLabel: t('account.signOutAccept'),
    accept: async () => {
      try {
        await auth.signOut()
        await navigateTo('/login')
      } catch (e) {
        showError(e, 'common.error', 'account.signOut')
      }
    },
  })
}

const menuItems = computed(() => {
  const items: AppActionMenuItem[] = []
  if (workspace.hasWorkspace && !viewOnly.value) {
    items.push({
      id: 'leave',
      label: t('account.leaveTeam'),
      icon: icons.users,
      tone: 'var(--app-ink)',
      run: confirmLeaveTeam,
    })
  }
  items.push({
    id: 'signout',
    label: t('account.signOut'),
    icon: icons.logout,
    tone: 'var(--app-destructive)',
    danger: true,
    run: confirmSignOut,
  })
  return items
})

useAppPullRefresh(() => workspace.loadCurrent({ quiet: true }))

useAppHeader(() => ({
  title: t('account.title'),
}))
</script>

<template>
  <div class="app-page">
    <AppHeaderTrailing>
      <button
        type="button"
        class="app-header-action"
        :aria-label="t('account.actionsMenuAria')"
        aria-haspopup="menu"
        :aria-expanded="actionsMenuOpen"
        @click="actionsMenuOpen = !actionsMenuOpen"
      >
        <AppIcon :name="icons.logout" />
      </button>
    </AppHeaderTrailing>

    <AppActionMenu v-model:open="actionsMenuOpen" :label="t('account.actionsMenuAria')" :items="menuItems" />

    <section class="account-hero app-panel app-panel--accent">
      <AppAvatar :name="auth.displayLabel" :src="photoUrl" size="3.75rem" font-size="var(--app-text-md)" />
      <div class="account-hero__body">
        <p class="account-hero__name">{{ auth.displayLabel }}</p>
        <p class="account-hero__meta">{{ emailLabel }}</p>
        <div v-if="rolePill || telegramLabel !== unlinkedLabel" class="account-hero__pills">
          <AppPill v-if="rolePill">{{ rolePill }}</AppPill>
          <AppPill v-if="telegramLabel !== unlinkedLabel" tone="muted">
            {{ telegramLabel }}
          </AppPill>
        </div>
      </div>
    </section>

    <div class="app-list-cards">
      <AppListRow :title="t('account.team')" :subtitle="teamSubtitle" to="/members" />
      <AppListRow :title="t('settings.email')" :subtitle="emailLabel" />
      <AppListRow :title="t('settings.telegram')" :subtitle="telegramLabel" />
      <AppListRow
        :title="t('account.settings')"
        :subtitle="t('account.settingsSubtitle')"
        to="/account/settings"
      />
      <AppListRow
        v-if="devMode"
        :title="t('devMode.title')"
        :subtitle="t('devMode.entrySubtitle')"
        to="/dev"
      />
    </div>
  </div>
</template>

<style scoped>
.account-hero {
  display: flex;
  align-items: center;
  gap: var(--app-space-4);
  padding: var(--app-space-5);
}

.account-hero__body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--app-space-1);
}

.account-hero__name {
  margin: 0;
  font-size: var(--app-text-xl);
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.account-hero__meta {
  margin: 0;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
  word-break: break-all;
}

.account-hero__pills {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-2);
  margin-top: var(--app-space-1);
}
</style>
