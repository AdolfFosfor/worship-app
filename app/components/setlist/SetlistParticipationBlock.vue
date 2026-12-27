<script setup lang="ts">
import type { SetlistRsvpStatus } from '~~/shared/types'

const props = defineProps<{
  setlistId: string
}>()

const workspace = useWorkspaceStore()
const auth = useAuthStore()
const { showError } = useAppToast()
const { t } = useAppLocale()
const { viewOnly } = useOfflineMode()
const { members, fetchMembers } = useMembers()
const { isOwnMember, memberName } = useMemberLabels()
const { rsvps, loading, fetchRsvps, upsertOwnStatus, saving } = useSetlistRsvps(() => props.setlistId)

const detailMemberId = ref<string | null>(null)

const statusByMember = computed(() => new Map(rsvps.value.map((r) => [r.memberId, r.status])))

function statusOf(memberId: string | null | undefined): SetlistRsvpStatus | null {
  return (memberId && statusByMember.value.get(memberId)) || null
}

function statusLabel(memberId: string) {
  return t(`setlist.rsvp.${statusOf(memberId) ?? 'pending'}`)
}

function dotClass(memberId: string) {
  return `setlist-rsvp__dot--${statusOf(memberId) ?? 'pending'}`
}

const respondedCount = computed(() => members.value.filter((m) => statusByMember.value.has(m.id)).length)

const ownMember = computed(() => {
  const uid = auth.user?.id
  if (!uid) return null
  return members.value.find((m) => m.userId === uid) ?? workspace.membership
})

const ownStatus = computed(() => statusOf(ownMember.value?.id))
const choicesDisabled = computed(() => saving.value || viewOnly.value)
const detailMember = computed(() => members.value.find((m) => m.id === detailMemberId.value) ?? null)

onMounted(() => {
  void Promise.all([fetchMembers(), fetchRsvps()]).catch(() => {
    showError(null, 'setlist.rsvp.loadFailed')
  })
})

watch(
  () => props.setlistId,
  () => {
    void fetchRsvps().catch(() => {})
  },
)

watch(useLiveSyncRevision(), () => {
  void Promise.all([fetchMembers({ quiet: true }), fetchRsvps()]).catch(() => {})
})

async function selectStatus(status: SetlistRsvpStatus) {
  if (choicesDisabled.value || ownStatus.value === status) return
  try {
    await upsertOwnStatus(status)
  } catch (e) {
    showError(e, 'setlist.rsvp.saveFailed')
    await fetchRsvps().catch(() => {})
  }
}
</script>

<template>
  <AppSection v-if="members.length || loading" class="setlist-rsvp" :title="t('setlist.rsvp.title')">
    <div class="setlist-rsvp__panel app-panel">
      <p class="setlist-rsvp__stats">
        {{ t('setlist.rsvp.responded', { answered: respondedCount, total: members.length }) }}
      </p>

      <AppScrollFade
        class="setlist-rsvp__avatars-fade"
        track-class="setlist-rsvp__avatars"
        role="list"
        :label="t('setlist.rsvp.title')"
      >
        <button
          v-for="member in members"
          :key="member.id"
          type="button"
          class="setlist-rsvp__avatar"
          role="listitem"
          :aria-label="`${memberName(member)}: ${statusLabel(member.id)}`"
          @click="detailMemberId = member.id"
        >
          <AppAvatar :name="memberName(member)" :src="member.avatarUrl" size="2.25rem" font-size="0.7rem">
            <span class="setlist-rsvp__dot" :class="dotClass(member.id)" />
          </AppAvatar>
        </button>
      </AppScrollFade>

      <RsvpChoices v-if="ownMember" :value="ownStatus" :disabled="choicesDisabled" @select="selectStatus" />
    </div>
  </AppSection>

  <AppBottomSheet v-if="detailMember" :label="memberName(detailMember)" @close="detailMemberId = null">
    <div class="setlist-rsvp-sheet__head">
      <AppAvatar :name="memberName(detailMember)" :src="detailMember.avatarUrl" size="3rem">
        <span class="setlist-rsvp__dot setlist-rsvp__dot--lg" :class="dotClass(detailMember.id)" />
      </AppAvatar>
      <div class="setlist-rsvp-sheet__copy">
        <p class="setlist-rsvp-sheet__name">
          {{ memberName(detailMember) }}
          <AppPill v-if="isOwnMember(detailMember)" tone="muted" size="sm">{{ t('members.you') }}</AppPill>
        </p>
        <p class="setlist-rsvp-sheet__status">{{ statusLabel(detailMember.id) }}</p>
      </div>
    </div>

    <RsvpChoices
      v-if="isOwnMember(detailMember)"
      class="setlist-rsvp-sheet__choices"
      :value="ownStatus"
      :disabled="choicesDisabled"
      @select="selectStatus"
    />
  </AppBottomSheet>
</template>

<style scoped>
.setlist-rsvp {
  margin-top: var(--app-space-4);
}

.setlist-rsvp__panel {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
  padding: var(--app-space-3) var(--app-space-4);
}

.setlist-rsvp__stats {
  margin: 0;
  font-size: var(--app-text-sm);
  font-weight: 550;
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.setlist-rsvp__avatars-fade {
  margin-inline: calc(var(--app-space-4) * -1);
}

.setlist-rsvp__avatars-fade :deep(.setlist-rsvp__avatars) {
  gap: var(--app-space-2);
  align-items: center;
  padding-block: 0.15rem;
  padding-inline: var(--app-space-4);
  margin-inline: 0;
}

.setlist-rsvp__avatar {
  display: inline-flex;
  flex-shrink: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.setlist-rsvp__dot {
  position: absolute;
  right: -0.05rem;
  bottom: -0.05rem;
  width: 0.62rem;
  height: 0.62rem;
  border-radius: var(--app-radius-full);
  border: 2px solid var(--app-surface);
  box-sizing: border-box;
}

.setlist-rsvp__dot--lg {
  right: 0;
  bottom: 0;
  width: 0.75rem;
  height: 0.75rem;
}

.setlist-rsvp__dot--yes {
  background: var(--app-success);
}

.setlist-rsvp__dot--maybe {
  background: var(--app-warn);
}

.setlist-rsvp__dot--no {
  background: var(--app-danger);
}

.setlist-rsvp__dot--pending {
  background: color-mix(in srgb, var(--app-muted) 70%, transparent);
}

.setlist-rsvp-sheet__head {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
}

.setlist-rsvp-sheet__copy {
  min-width: 0;
  flex: 1;
}

.setlist-rsvp-sheet__name {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  margin: 0;
  font-size: var(--app-text-lg);
  font-weight: 650;
  letter-spacing: -0.02em;
}

.setlist-rsvp-sheet__status {
  margin: 0.2rem 0 0;
  font-size: var(--app-text-sm);
  font-weight: 500;
  color: var(--app-muted);
}

.setlist-rsvp-sheet__choices {
  margin-top: var(--app-space-5);
}
</style>
