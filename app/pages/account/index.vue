<script setup lang="ts">
import type { AppActionMenuItem } from '~/components/AppActionMenu.vue'
import type { AppLocale } from '~~/shared/i18n/locales'
import { resolveAuthDisplayName } from '~/stores/auth'
import { authErrorMessage } from '~/utils/authError'
import { resolveDevAccount, switchDevMockAccount } from '~/utils/devAccount'
import type { InputTextRef } from '~/utils/dom'
import { icons } from '~/utils/icons'

const auth = useAuthStore()
const workspace = useWorkspaceStore()
const telegram = useTelegramApp()
const { notify, showError, showSuccess } = useAppToast()
const { requireDanger } = useAppConfirm()
const { locale, localeOptions, setLocale, t } = useAppLocale()
const { viewOnly } = useOfflineMode()
const { memberRole } = useMemberLabels()
const { enabled: devMode } = useDevMode()

type Editor = 'name' | 'email' | 'telegram'

const actionsMenuOpen = ref(false)
const editor = ref<Editor | null>(null)
const displayNameInput = ref('')
const emailInput = ref('')
const busy = ref(false)
const lastError = ref<string | null>(null)

const focusProxy = ref<{ focus: () => void } | null>(null)
const editorInput = ref<InputTextRef>(null)

const isDev = import.meta.dev
const devMockAccount = computed(() => resolveDevAccount())
const devAccounts = [
  { id: 'owner', label: 'settings.devOwner', hint: 'settings.devOwnerHint' },
  { id: 'fkidway', label: 'settings.devPartner', hint: 'settings.devPartnerHint' },
] as const

const photoUrl = computed(() => auth.user?.photoUrl || telegram.user.value?.photo_url || null)

const emailLinked = computed(() => Boolean(auth.user?.hasRealEmail && auth.user.email))
const emailPending = computed(() => auth.user?.pendingEmail ?? null)
const telegramLinked = computed(() => Boolean(auth.user?.telegramId))

const emailLabel = computed(() => {
  if (emailPending.value) return `${emailPending.value} ${t('account.emailPendingSuffix')}`
  if (emailLinked.value) return auth.user?.email ?? ''
  return t('account.unlinked')
})

const telegramLabel = computed(() => {
  if (!auth.user?.telegramId) return t('account.unlinked')
  if (auth.user.username) return `@${auth.user.username}`
  return `ID ${auth.user.telegramId}`
})

const canLinkTelegramNow = computed(() => Boolean(telegram.getInitDataRaw()) || telegram.isMocked.value)

const nameHint = computed(() => {
  const user = auth.user
  const fromTg = user && !user.displayName ? [user.firstName, user.lastName].filter(Boolean).join(' ') : ''
  return fromTg ? t('settings.displayNameHintTelegram', { name: fromTg }) : t('settings.displayNameHint')
})

const nameDirty = computed(() => {
  const next = displayNameInput.value.trim()
  return Boolean(next) && next !== resolveAuthDisplayName(auth.user)
})

const localeModel = computed<AppLocale>({
  get: () => locale.value,
  set: (next) => setLocale(next),
})

async function refreshAccount() {
  try {
    await auth.refreshUser()
  } catch {
    /* оставляем локальное значение */
  }
}

onMounted(refreshAccount)

function closeEditor() {
  editor.value = null
  lastError.value = null
}

function toggleEditor(next: Editor) {
  if (busy.value) return
  if (editor.value === next) {
    closeEditor()
    return
  }
  if (viewOnly.value) return
  lastError.value = null
  if (next === 'name') displayNameInput.value = resolveAuthDisplayName(auth.user)
  if (next === 'email') emailInput.value = ''
  if (next !== 'telegram') focusProxy.value?.focus()
  editor.value = next
  if (next !== 'telegram') void nextTick(() => editorInput.value?.$el?.focus({ preventScroll: true }))
}

onDeactivated(() => {
  if (!busy.value) closeEditor()
})

async function submit(summaryKey: string, fallbackKey: string, life: number, run: () => Promise<void>) {
  if (viewOnly.value || busy.value) return
  busy.value = true
  lastError.value = null
  try {
    await run()
    useHaptics().success()
    closeEditor()
  } catch (e) {
    const detail = authErrorMessage(e, fallbackKey)
    lastError.value = detail
    notify('error', t(summaryKey), detail, life)
  } finally {
    busy.value = false
  }
}

function submitDisplayName() {
  if (!nameDirty.value) return
  return submit('settings.displayName', 'settings.errorSaveName', 6000, async () => {
    const saved = await auth.updateDisplayName(displayNameInput.value)
    if (workspace.membership && workspace.membership.userId === auth.user?.id) {
      workspace.membership = { ...workspace.membership, displayName: saved }
    }
    showSuccess(t('settings.displayNameSaved'), { life: 2500 })
  })
}

function submitEmail() {
  const email = emailInput.value.trim()
  if (!email) return
  return submit('settings.email', 'settings.errorBindEmail', 8000, async () => {
    await auth.linkEmail(email)
    showSuccess(t('settings.emailBound'), { detail: t('settings.emailBoundDetail'), life: 5000 })
  })
}

async function submitTelegram() {
  if (viewOnly.value) return
  const raw = await telegram.waitForInitDataRaw(1200)
  if (!raw) {
    notify('warn', t('settings.telegram'), t('settings.telegramNeedClient'), 5000)
    return
  }
  return submit('settings.telegram', 'settings.errorBindTelegram', 8000, async () => {
    await auth.linkTelegram(raw)
    showSuccess(t('settings.telegram'), { detail: t('settings.telegramBoundDetail'), life: 5000 })
  })
}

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

useAppPullRefresh(async () => {
  await Promise.all([workspace.loadCurrent({ quiet: true }), refreshAccount()])
})

useAppHeader(() => ({
  title: t('settings.title'),
}))
</script>

<template>
  <div class="app-page">
    <AppFocusProxy ref="focusProxy" />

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

    <section class="account-profile app-panel app-panel--accent">
      <div class="account-profile__main">
        <AppAvatar :name="auth.displayLabel" :src="photoUrl" size="3.5rem" font-size="var(--app-text-md)" />
        <div class="account-profile__body">
          <p class="account-profile__name">{{ auth.displayLabel }}</p>
          <p class="account-profile__caption">{{ t('settings.displayNameLabel') }}</p>
        </div>
        <button
          type="button"
          class="account-profile__edit"
          :aria-label="editor === 'name' ? t('common.cancel') : t('settings.editName')"
          :aria-expanded="editor === 'name'"
          :disabled="viewOnly && editor !== 'name'"
          @click="toggleEditor('name')"
        >
          <AppIcon :name="editor === 'name' ? icons.close : icons.editPen2" size="1.1rem" />
        </button>
      </div>

      <form v-if="editor === 'name'" class="account-form account-profile__form" @submit.prevent="submitDisplayName">
        <InputText
          ref="editorInput"
          v-model="displayNameInput"
          class="w-full"
          :aria-label="t('settings.displayName')"
          :placeholder="t('settings.displayNamePlaceholder')"
          maxlength="80"
          autocomplete="off"
          spellcheck="false"
          :disabled="viewOnly"
          @keydown.esc="closeEditor"
        />
        <p class="account-hint">{{ nameHint }}</p>
        <p v-if="lastError" class="account-error app-select-text">{{ lastError }}</p>
        <Button
          type="submit"
          :label="t('settings.displayNameSave')"
          class="w-full"
          :loading="busy"
          :disabled="viewOnly || !nameDirty"
        />
      </form>
    </section>

    <AppSection :title="t('account.team')">
      <div class="account-group app-panel">
        <AccountRow
          :icon="icons.usersLinear"
          :title="workspace.workspace?.name ?? t('account.noTeam')"
          :value="workspace.membership ? memberRole(workspace.membership) : undefined"
          to="/members"
        />
      </div>
    </AppSection>

    <AppSection :title="t('settings.signInMethods')">
      <div class="account-group app-panel">
        <div class="account-group__item">
          <AccountRow
            :icon="icons.email"
            :title="t('settings.email')"
            :value="emailLabel"
            :action="!emailLinked && !emailPending"
            :expanded="editor === 'email'"
            :disabled="viewOnly && editor !== 'email'"
            @click="!emailLinked && !emailPending && toggleEditor('email')"
          >
            <AppIcon v-if="emailLinked && !emailPending" :name="icons.linked" class="account-linked" />
            <span v-else-if="!emailPending" class="account-bind">{{ t('settings.bind') }}</span>
          </AccountRow>
          <p v-if="emailPending" class="account-hint account-group__note">{{ t('settings.emailPendingHint') }}</p>
          <form v-else-if="editor === 'email'" class="account-form account-group__form" @submit.prevent="submitEmail">
            <InputText
              ref="editorInput"
              v-model="emailInput"
              type="email"
              class="w-full"
              :aria-label="t('settings.emailLabel')"
              :placeholder="t('settings.emailPlaceholder')"
              autocomplete="email"
              :disabled="viewOnly"
              @keydown.esc="closeEditor"
            />
            <p class="account-hint">{{ t('settings.emailHint') }}</p>
            <p v-if="lastError" class="account-error app-select-text">{{ lastError }}</p>
            <Button
              type="submit"
              :label="t('settings.emailBind')"
              class="w-full"
              :loading="busy"
              :disabled="viewOnly || !emailInput.trim()"
            />
          </form>
        </div>

        <div class="account-group__item">
          <AccountRow
            :icon="icons.telegram"
            :title="t('settings.telegram')"
            :value="telegramLabel"
            :action="!telegramLinked"
            :expanded="editor === 'telegram'"
            :disabled="viewOnly && editor !== 'telegram'"
            @click="!telegramLinked && toggleEditor('telegram')"
          >
            <AppIcon v-if="telegramLinked" :name="icons.linked" class="account-linked" />
            <span v-else class="account-bind">{{ t('settings.bind') }}</span>
          </AccountRow>
          <div v-if="editor === 'telegram'" class="account-form account-group__form">
            <p v-if="!canLinkTelegramNow" class="account-hint">{{ t('settings.telegramOpenHint') }}</p>
            <p v-else-if="!emailLinked" class="account-hint">{{ t('settings.telegramBothHint') }}</p>
            <p v-if="lastError" class="account-error app-select-text">{{ lastError }}</p>
            <Button
              :label="t('settings.telegramBind')"
              class="w-full"
              :loading="busy"
              :disabled="viewOnly || !canLinkTelegramNow"
              @click="submitTelegram"
            />
          </div>
        </div>
      </div>
      <p v-if="!emailLinked || !telegramLinked" class="account-hint account-hint--outside">
        {{ t('settings.lead') }}
      </p>
    </AppSection>

    <AppSection :title="t('settings.language')">
      <AppSegmentedControl v-model="localeModel" :options="localeOptions" :aria-label="t('settings.language')" />
      <p v-if="telegram.isTelegramEnvironment.value" class="account-hint account-hint--outside">
        {{ t('settings.languageHintTelegram') }}
      </p>
    </AppSection>

    <div v-if="devMode" class="account-group app-panel">
      <AccountRow
        :icon="icons.devMode"
        :title="t('devMode.title')"
        :value="t('devMode.entrySubtitle')"
        to="/dev"
      />
    </div>

    <AppSection v-if="isDev && telegram.isMocked.value" :title="t('settings.devAccount')">
      <div class="account-group app-panel" role="radiogroup" :aria-label="t('settings.devAccount')">
        <button
          v-for="account in devAccounts"
          :key="account.id"
          type="button"
          class="account-dev account-group__item"
          role="radio"
          :aria-checked="devMockAccount === account.id"
          @click="devMockAccount !== account.id && switchDevMockAccount(account.id)"
        >
          <span class="account-dev__body">
            <span class="account-dev__title">{{ t(account.label) }}</span>
            <span class="account-hint">{{ t(account.hint) }}</span>
          </span>
          <AppIcon v-if="devMockAccount === account.id" :name="icons.linked" class="account-linked" />
        </button>
      </div>
    </AppSection>
  </div>
</template>

<style scoped>
.account-profile {
  padding: var(--app-space-4);
}

.account-profile__main {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
}

.account-profile__body {
  flex: 1;
  min-width: 0;
}

.account-profile__name {
  margin: 0;
  overflow: hidden;
  font-size: var(--app-text-xl);
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--app-ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-profile__caption {
  margin: 0.1rem 0 0;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
}

.account-profile__edit {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2.4rem;
  height: 2.4rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-accent-text);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform var(--app-duration) var(--app-ease);
}

.account-profile__edit:active {
  transform: scale(0.94);
}

.account-profile__edit:disabled {
  opacity: 0.45;
  cursor: default;
}

.account-profile__form {
  margin-top: var(--app-space-4);
}

.account-group {
  box-shadow: inset 0 0 0 1px var(--app-border);
}

.account-group__item + .account-group__item {
  border-top: 1px solid var(--app-border);
}

.account-group__form {
  padding: 0 var(--app-page-inline) var(--app-space-4);
}

.account-group__note {
  padding: 0 var(--app-page-inline) var(--app-space-3);
}

.account-form {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.account-hint {
  margin: 0;
  font-size: var(--app-text-xs);
  line-height: 1.45;
  color: var(--app-muted);
}

.account-hint--outside {
  padding-inline: var(--app-space-1);
}

.account-error {
  margin: 0;
  padding: var(--app-space-3);
  border: 1px solid color-mix(in srgb, var(--app-danger) 35%, transparent);
  border-radius: var(--app-radius-sm);
  background: color-mix(in srgb, var(--app-danger) 12%, transparent);
  font-size: var(--app-text-sm);
  line-height: 1.4;
  color: var(--app-ink);
  word-break: break-word;
}

.account-linked {
  color: var(--app-success);
}

.account-bind {
  font-size: var(--app-text-sm);
  font-weight: 650;
  color: var(--app-accent-text);
  white-space: nowrap;
}

.account-dev {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  width: 100%;
  padding: 0.75rem var(--app-page-inline);
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.account-dev__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.account-dev__title {
  font-size: var(--app-text-md);
  font-weight: 600;
  color: var(--app-ink);
}
</style>
