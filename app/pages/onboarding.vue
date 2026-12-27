<script setup lang="ts">
import { readDevSessionEmail, rememberDevSessionEmail } from '~/utils/devAccount'
import type { InputTextRef } from '~/utils/dom'

definePageMeta({
  hideNav: true,
})

type Mode = 'create' | 'join'

const MODES = [
  {
    id: 'create',
    tab: 'onboarding.tabCreate',
    label: 'onboarding.teamNameLabel',
    placeholder: 'onboarding.teamNamePlaceholder',
    submit: 'common.create',
    toast: 'onboarding.teamToast',
  },
  {
    id: 'join',
    tab: 'onboarding.tabJoin',
    label: 'onboarding.inviteCodeLabel',
    placeholder: 'onboarding.inviteCodePlaceholder',
    submit: 'onboarding.joinSubmit',
    toast: 'onboarding.inviteToast',
  },
] as const

const workspace = useWorkspaceStore()
const auth = useAuthStore()
const telegram = useTelegramApp()
const config = useRuntimeConfig()
const { showError } = useAppToast()
const { t } = useAppLocale()

const mode = ref<Mode>('create')
const values = reactive<Record<Mode, string>>({ create: '', join: '' })
const busy = ref(false)
const recoveringDev = ref(false)

/** Browser + dev mock: mock TG user has no team — offer Dev Login. */
const showDevEscape = computed(
  () => Boolean(config.public.allowTelegramDevMock) && !telegram.isTelegramEnvironment.value,
)

async function goDevLogin() {
  recoveringDev.value = true
  try {
    const email = readDevSessionEmail()
    await auth.signInWithDevSession(email)
    rememberDevSessionEmail(email)
    await workspace.loadCurrent()
    if (workspace.hasWorkspace) {
      await navigateTo('/')
      return
    }
    await auth.signOut()
    await navigateTo('/login')
  } catch {
    await navigateTo('/login')
  } finally {
    recoveringDev.value = false
  }
}

onMounted(() => {
  if (showDevEscape.value && !workspace.hasWorkspace) void goDevLogin()
})

const inputs: Partial<Record<Mode, InputTextRef>> = {}
/** Keeps the soft keyboard alive while the real field mounts / switches. */
const focusProxy = ref<{ focus: () => void } | null>(null)

function setMode(next: Mode) {
  // Proxy focus in the same user gesture, then hand off to the visible field.
  focusProxy.value?.focus()
  mode.value = next
  void nextTick(() => inputs[next]?.$el?.focus({ preventScroll: true }))
}

async function submit(form: (typeof MODES)[number]) {
  const value = values[form.id].trim()
  if (!value) return
  busy.value = true
  try {
    if (form.id === 'create') await workspace.createWorkspace(value)
    else await workspace.joinByInviteCode(value)
    useHaptics().success()
    await navigateTo('/')
  } catch (e) {
    showError(e, 'common.error', form.toast)
  } finally {
    busy.value = false
  }
}

useAppHeader(() => ({
  title: t('onboarding.title'),
}))
</script>

<template>
  <div class="app-page">
    <AppFocusProxy ref="focusProxy" />

    <p v-if="showDevEscape" class="onboarding__dev">
      <button
        type="button"
        class="app-cta app-cta--ghost onboarding__dev-btn"
        :disabled="recoveringDev"
        @click="goDevLogin"
      >
        {{ recoveringDev ? t('common.loading') : t('auth.devLogin') }}
      </button>
    </p>

    <div class="onboarding__tabs" data-haptic="tick">
      <button
        v-for="form in MODES"
        :key="form.id"
        type="button"
        class="onboarding__tab"
        :class="{ 'onboarding__tab--active': mode === form.id }"
        @click="setMode(form.id)"
      >
        {{ t(form.tab) }}
      </button>
    </div>

    <!-- v-show: keep both inputs mounted so focus handoff stays in the gesture chain -->
    <form
      v-for="form in MODES"
      v-show="mode === form.id"
      :key="form.id"
      class="onboarding__form"
      @submit.prevent="submit(form)"
    >
      <label class="onboarding__field">
        <span>{{ t(form.label) }}</span>
        <InputText
          :ref="(el) => { inputs[form.id] = el as InputTextRef }"
          v-model="values[form.id]"
          class="w-full"
          :placeholder="t(form.placeholder)"
        />
      </label>
      <Button
        type="submit"
        :label="t(form.submit)"
        class="w-full"
        :loading="busy"
        :disabled="!values[form.id].trim()"
      />
    </form>
  </div>
</template>

<style scoped>
.onboarding__dev {
  margin: 0 0 var(--app-space-3);
}

.onboarding__dev-btn {
  width: 100%;
}

.onboarding__tabs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--app-space-1);
  padding: var(--app-space-1);
  border-radius: var(--app-control-radius);
  background: var(--app-surface);
}

.onboarding__tab {
  min-height: 2.5rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: transparent;
  color: var(--app-muted);
  font: inherit;
  font-weight: 650;
  letter-spacing: -0.01em;
  cursor: pointer;
  transition:
    background-color var(--app-duration) var(--app-ease),
    color var(--app-duration) var(--app-ease);
}

.onboarding__tab--active {
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
}

.onboarding__form {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
}

.onboarding__field {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  font-size: var(--app-text-sm);
  font-weight: 600;
  color: var(--app-section-header);
}
</style>
