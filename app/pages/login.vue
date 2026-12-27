<script setup lang="ts">
import { authErrorMessage } from '~/utils/authError'
import { restoreTelegramSession } from '~/utils/auth/restoreTelegramSession'
import {
  DEV_SESSION_EMAIL,
  readDevSessionEmail,
  rememberDevSessionEmail,
} from '~/utils/devAccount'
import { safeInternalPath } from '~/utils/safeInternalPath'

definePageMeta({
  hideNav: true,
  public: true,
})

useAppHeader({ visible: false })

const auth = useAuthStore()
const telegram = useTelegramApp()
const { notify, showSuccess } = useAppToast()
const config = useRuntimeConfig()
const route = useRoute()
const { t } = useAppLocale()

const email = ref(DEV_SESSION_EMAIL)
const sent = ref(false)
const busy = ref(false)
const telegramFailed = ref(false)

/** Real Mini App only — browser mock uses Magic Link / dev session. */
const showTelegram = computed(() => telegram.isTelegramEnvironment.value)
/** Dev-вход только вне Telegram и только при явном флаге. */
const allowDevSession = computed(
  () => Boolean(config.public.allowTelegramDevMock) && !showTelegram.value,
)
function loginRedirectTarget() {
  return safeInternalPath(route.query.redirect, '/')
}

async function loginTelegram() {
  busy.value = true
  telegramFailed.value = false
  try {
    const restored = await restoreTelegramSession({ wait: true, remint: true })
    if (restored || auth.isAuthenticated) {
      await navigateTo(loginRedirectTarget())
      return
    }
    const raw = await telegram.waitForInitDataRaw()
    if (!raw) {
      throw new Error(t('auth.telegramRetryHint'))
    }
    await auth.signInWithTelegram(raw)
    await navigateTo(loginRedirectTarget())
  } catch (e) {
    telegramFailed.value = true
    notify('error', t('auth.toastTitle'), authErrorMessage(e, 'auth.telegramRetryHint'), 6000)
  } finally {
    busy.value = false
  }
}

async function loginEmail() {
  if (!email.value.trim()) return
  busy.value = true
  try {
    await auth.signInWithEmail(email.value.trim())
    sent.value = true
    showSuccess(t('auth.magicLinkSent'), { detail: t('auth.magicLinkDetail'), life: 5000 })
  } catch (e) {
    notify('error', t('auth.toastTitle'), authErrorMessage(e, 'common.error'), 6000)
  } finally {
    busy.value = false
  }
}

async function loginDev() {
  if (!allowDevSession.value) return
  const trimmed = email.value.trim()
  if (!trimmed) {
    notify('warn', t('auth.devLoginTitle'), t('settings.emailPlaceholder'), 2500)
    return
  }
  busy.value = true
  try {
    await auth.signInWithDevSession(trimmed)
    rememberDevSessionEmail(trimmed)
    const workspace = useWorkspaceStore()
    await workspace.loadCurrent()
    await navigateTo(workspace.hasWorkspace ? '/' : '/onboarding')
  } catch (e) {
    notify('error', t('auth.devLoginTitle'), authErrorMessage(e, 'common.error'), 6000)
  } finally {
    busy.value = false
  }
}

async function resumeTelegramLogin() {
  if (auth.isAuthenticated) {
    await navigateTo(loginRedirectTarget())
    return true
  }
  if (!telegram.isTelegramEnvironment.value) return false
  const restored = await restoreTelegramSession({ wait: true, remint: true })
  if (restored || auth.isAuthenticated) {
    await navigateTo(loginRedirectTarget())
    return true
  }
  return false
}

onMounted(async () => {
  if (allowDevSession.value) {
    email.value = readDevSessionEmail()
  }
  if (auth.isAuthenticated) {
    await navigateTo(loginRedirectTarget())
    return
  }
  // Silent Telegram login only inside real Mini App
  if (telegram.isTelegramEnvironment.value) {
    const entered = await resumeTelegramLogin()
    if (!entered) await loginTelegram()
    return
  }
  // Browser + dev mock: сразу войти основным аккаунтом, без клика
  if (allowDevSession.value && email.value.trim()) {
    await loginDev()
  }
})

function onLoginVisible() {
  if (document.visibilityState !== 'visible') return
  if (!telegram.isTelegramEnvironment.value) return
  void resumeTelegramLogin()
}

useEventListener(document, 'visibilitychange', onLoginVisible)
useEventListener(window, 'pageshow', onLoginVisible)

watch(
  () => auth.isAuthenticated,
  (ok) => {
    if (ok && route.path === '/login') {
      void navigateTo(loginRedirectTarget())
    }
  },
)
</script>

<template>
  <div class="app-page">
    <div class="login">
      <h1 class="app-page-title">{{ t('app.name') }}</h1>
      <p class="login__lead">{{ t('auth.lead') }}</p>

      <Button
        v-if="showTelegram"
        :label="t('auth.loginTelegram')"
        class="w-full"
        :loading="busy"
        @click="loginTelegram"
      />

      <p v-if="showTelegram && telegramFailed" class="login__tg-hint">
        {{ t('auth.telegramRetryHint') }}
      </p>

      <!-- В настоящем TMA — только Telegram, без email/dev -->
      <template v-if="!showTelegram">
        <form class="login__email" @submit.prevent="allowDevSession ? loginDev() : loginEmail()">
          <InputText
            v-model="email"
            type="email"
            class="w-full"
            :placeholder="t('settings.emailPlaceholder')"
            autocomplete="email"
          />
          <Button
            v-if="allowDevSession"
            type="submit"
            :label="t('auth.devLogin')"
            class="w-full"
            :loading="busy"
          />
          <Button
            type="button"
            :label="t('auth.sendMagicLink')"
            :severity="allowDevSession ? 'secondary' : undefined"
            class="w-full"
            :disabled="busy"
            :loading="busy && !allowDevSession"
            @click="loginEmail"
          />
        </form>

        <p v-if="allowDevSession" class="login__dev-hint">
          {{ t('auth.devHint') }}
        </p>
        <p v-if="sent" class="login__hint">{{ t('auth.checkEmailHint') }}</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.login {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-5);
  padding-top: var(--app-space-8);
  max-width: 22rem;
  margin-inline: auto;
  width: 100%;
}

.login .app-page-title {
  font-size: var(--app-text-2xl);
  letter-spacing: -0.04em;
}

.login__lead {
  margin: -0.5rem 0 0;
  color: var(--app-muted);
  font-size: var(--app-text-md);
  line-height: 1.4;
}

.login__email {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.login__hint {
  margin: 0;
  color: var(--app-success);
  font-size: var(--app-text-sm);
}

.login__dev-hint,
.login__tg-hint {
  margin: 0;
  color: var(--app-muted);
  font-size: var(--app-text-xs);
  line-height: 1.4;
}

.login__tg-hint {
  color: var(--app-accent-text);
}
</style>
