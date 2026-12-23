<script setup lang="ts">
definePageMeta({
  hideNav: true,
  public: true,
})

const route = useRoute()
const auth = useAuthStore()
const workspace = useWorkspaceStore()
const toast = useToast()
const { t } = useAppLocale()
const { viewOnly } = useOfflineMode()
const code = computed(() => String(route.params.code ?? '').trim())

const busy = ref(false)
const done = ref(false)

async function goHome() {
  await navigateTo('/')
}

async function accept() {
  if (viewOnly.value || busy.value || done.value) return
  if (!code.value) {
    toast.add({
      severity: 'error',
      summary: t('invite.title'),
      detail: t('invite.noCode'),
      life: 4000,
    })
    return
  }
  if (!auth.isAuthenticated) {
    await navigateTo({ path: '/login', query: { redirect: `/invite/${code.value}` } })
    return
  }

  busy.value = true
  try {
    await workspace.joinByInviteCode(code.value)
    done.value = true
    toast.add({
      severity: 'success',
      summary: t('common.done'),
      detail: t('invite.joined'),
      life: 2500,
    })
    await goHome()
  } catch (e) {
    toast.add({
      severity: 'error',
      summary: t('invite.title'),
      detail: e instanceof Error ? e.message : t('invite.error'),
      life: 4000,
    })
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (auth.isAuthenticated) void accept()
})

watch(
  () => auth.isAuthenticated,
  (ok) => {
    if (ok && !done.value && !busy.value) void accept()
  },
)
useAppHeader(() => ({
  title: t('invite.title'),
}))
</script>

<template>
  <div class="app-page">
    <p class="invite__code">{{ t('invite.codeLabel') }} {{ code }}</p>
    <Button
      :label="t('invite.join')"
      class="w-full"
      :loading="busy"
      :disabled="done || viewOnly"
      @click="accept"
    />
  </div>
</template>

<style scoped>
.invite__code {
  margin: 0;
  font-size: var(--app-text-lg);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-align: center;
}
</style>
