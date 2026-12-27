<script setup lang="ts">
import type { MemberRole, WorkspaceMember } from '~~/shared/types'
import { icons } from '~/utils/icons'

const workspace = useWorkspaceStore()
const { members, loading, error, fetchMembers, updateRole, removeMember } = useMembers()
const { showError, showSuccess } = useAppToast()
const { requireDanger } = useAppConfirm()
const { copy } = useClipboard()
const { shareInvite, botUsername } = useInviteShare()
const { t } = useAppLocale()
const { isOwnMember, memberName, memberRole } = useMemberLabels()
const displayModeOpen = useDisplayModePrompt()

const MEMBER_ROLES: MemberRole[] = ['administrator', 'worship_leader', 'musician']

const roleOptions = computed(() =>
  MEMBER_ROLES.map((value) => ({ value, label: t(`members.role.${value}`) })),
)

const editorMemberId = ref<string | null>(null)
const draftRole = ref<MemberRole>('musician')
const draftTitle = ref('')
const saving = ref(false)

const editorMember = computed(() => members.value.find((m) => m.id === editorMemberId.value) ?? null)

function canEdit(member: WorkspaceMember) {
  return workspace.canEditMembers && !isOwnMember(member)
}

onMounted(() => {
  void fetchMembers()
})

useAppPullRefresh(() => fetchMembers({ quiet: true }))

async function copyInviteCode() {
  if (!workspace.workspace) return
  await copy(workspace.workspace.inviteCode)
  showSuccess(t('members.codeCopied'))
}

function inviteViaTelegram() {
  if (!workspace.workspace) return
  try {
    shareInvite(workspace.workspace.inviteCode, workspace.workspace.name)
  } catch (e) {
    showError(e, 'members.telegramOpenFailed', 'members.invite')
  }
}

function openEditor(member: WorkspaceMember) {
  if (!canEdit(member)) return
  editorMemberId.value = member.id
  draftRole.value = member.role
  draftTitle.value = member.roleTitle ?? ''
}

function closeEditor() {
  editorMemberId.value = null
  saving.value = false
}

async function saveEditor() {
  const member = editorMember.value
  if (!member || saving.value) return
  saving.value = true
  try {
    await updateRole(member.id, draftRole.value, draftTitle.value)
    useHaptics().success()
    closeEditor()
  } catch (e) {
    showError(e, 'common.saveFailed')
    await fetchMembers()
  } finally {
    saving.value = false
  }
}

function confirmRemove(member: WorkspaceMember) {
  requireDanger({
    title: t('members.removeConfirmTitle', { name: memberName(member) }),
    message: t('members.removeConfirmMessage'),
    accept: async () => {
      try {
        await removeMember(member.id)
        closeEditor()
      } catch (e) {
        showError(e, 'common.deleteFailed')
      }
    },
  })
}

useAppHeader(() => ({
  title: t('members.title'),
  subtitle: workspace.workspace?.name ?? null,
}))
</script>

<template>
  <div class="app-page">
    <AppSection v-if="workspace.canEditMembers" :title="t('members.inviteSection')">
      <div class="invite-hero app-panel app-panel--accent">
        <AppPill>{{ t('members.code') }}</AppPill>
        <p class="invite-hero__code">{{ workspace.workspace?.inviteCode }}</p>
        <div class="invite-hero__actions">
          <button type="button" class="invite-btn invite-btn--ghost" @click="copyInviteCode">
            <AppIcon :name="icons.copy" size="1.05rem" />
            {{ t('members.copy') }}
          </button>
          <button
            type="button"
            class="invite-btn"
            :disabled="!botUsername"
            @click="inviteViaTelegram"
          >
            <AppIcon :name="icons.share" size="1.05rem" />
            {{ t('members.shareTelegram') }}
          </button>
        </div>
      </div>
    </AppSection>

    <AppSection v-if="workspace.canChooseDisplayMode" :title="t('members.displaySection')">
      <button
        type="button"
        class="display-mode app-panel"
        aria-haspopup="dialog"
        :aria-expanded="displayModeOpen"
        @click="displayModeOpen = true"
      >
        <span class="display-mode__copy">
          <span class="display-mode__name">{{ t('members.displayMode') }}</span>
          <span class="display-mode__value">
            {{ workspace.baktishtStyle ? t('members.familiarDisplay') : t('displayMode.advanced') }}
          </span>
        </span>
        <AppIcon class="display-mode__chevron" :name="icons.chevronRight" size="1.15rem" />
      </button>
    </AppSection>

    <AppSection v-if="loading && !members.length" :title="t('members.sectionList')">
      <SkeletonListRows :rows="5" />
    </AppSection>
    <AppError v-else-if="error" :message="error" @retry="fetchMembers" />
    <AppEmptyState v-else-if="!members.length" :title="t('members.empty')" />

    <AppSection v-else :title="t('members.sectionList')">
      <div class="members-list app-list-cards">
        <div
          v-for="member in members"
          :key="member.id"
          class="member-row"
          :class="{ 'member-row--action': canEdit(member) }"
          :role="canEdit(member) ? 'button' : undefined"
          :tabindex="canEdit(member) ? 0 : undefined"
          @click="openEditor(member)"
          @keydown.enter.prevent="openEditor(member)"
          @keydown.space.prevent="openEditor(member)"
        >
          <AppAvatar :name="memberName(member)" :src="member.avatarUrl" />

          <div class="member-row__body">
            <div class="member-row__name-row">
              <p class="member-row__name">{{ memberName(member) }}</p>
              <AppPill v-if="isOwnMember(member)" tone="muted" size="sm">{{ t('members.you') }}</AppPill>
            </div>
            <p class="member-row__role">{{ memberRole(member) }}</p>
          </div>

          <AppIcon
            v-if="canEdit(member)"
            :name="icons.chevronRight"
            class="member-row__chevron"
            size="1.05rem"
          />
        </div>
      </div>
    </AppSection>

    <AppBottomSheet
      v-if="editorMember"
      :label="t('members.roleAria', { role: memberName(editorMember) })"
      @close="closeEditor"
    >
      <div class="member-sheet__head">
        <AppAvatar :name="memberName(editorMember)" :src="editorMember.avatarUrl" size="2.75rem" />
      <div class="member-sheet__head-copy">
          <p class="member-sheet__title">{{ memberName(editorMember) }}</p>
          <p class="member-sheet__subtitle">{{ t('members.roleSubtitle') }}</p>
        </div>
      </div>

      <AppSegmentedControl
        v-model="draftRole"
        class="member-sheet__roles"
        :options="roleOptions"
        :aria-label="t('members.roleGroupAria')"
      />

      <label class="member-sheet__field">
        <span class="member-sheet__label">{{ t('members.displayAsLabel') }}</span>
        <InputText
          v-model="draftTitle"
          class="w-full"
          :placeholder="t(`members.role.${draftRole}`)"
          maxlength="40"
          autocomplete="off"
        />
        <span class="member-sheet__hint">
          {{ t('members.displayAsHint') }}
        </span>
      </label>

      <div class="member-sheet__actions">
        <button
          type="button"
          class="member-sheet__save"
          :disabled="saving"
          @click="saveEditor"
        >
          {{ saving ? t('common.saving') : t('common.done') }}
        </button>
        <button
          type="button"
          class="member-sheet__remove"
          :disabled="saving"
          @click="confirmRemove(editorMember)"
        >
          {{ t('members.removeFromTeam') }}
        </button>
      </div>
    </AppBottomSheet>
  </div>
</template>

<style scoped>
.invite-hero {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--app-space-3);
  padding: var(--app-space-5);
}

.invite-hero__code {
  margin: 0;
  font-size: var(--app-text-2xl);
  font-weight: 700;
  letter-spacing: 0.12em;
  color: var(--app-ink);
}

.invite-hero__actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: var(--app-space-2);
  width: 100%;
}

.invite-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--app-space-2);
  min-height: 2.5rem;
  width: 100%;
  padding: 0 0.75rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-accent);
  color: var(--app-accent-contrast);
  font: inherit;
  font-weight: 650;
  font-size: var(--app-text-sm);
  letter-spacing: -0.01em;
  white-space: nowrap;
  cursor: pointer;
}

.invite-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.invite-btn--ghost {
  background: var(--app-hover);
  color: var(--app-ink);
}

.display-mode {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-3);
  width: 100%;
  padding: var(--app-space-3) var(--app-page-inline);
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.display-mode__copy {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.display-mode__name {
  font-size: var(--app-text-md);
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--app-ink);
}

.display-mode__value {
  font-size: var(--app-text-sm);
  font-weight: 450;
  line-height: 1.35;
  color: var(--app-muted);
}

.display-mode__chevron {
  color: var(--app-muted);
}

.member-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  width: 100%;
  min-height: 3.75rem;
  padding: 0.85rem var(--app-page-inline);
  border: 0;
  outline: none;
  color: inherit;
  font: inherit;
  text-align: left;
  transition: background-color var(--app-duration) var(--app-ease);
}

.member-row--action {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.member-row--action:hover,
.member-row--action:focus,
.member-row--action:focus-visible,
.member-row--action:active {
  outline: none;
}

@media (hover: hover) and (pointer: fine) {
  .member-row--action:hover {
    background: color-mix(in srgb, var(--app-ink) 3.5%, var(--app-surface));
  }
}

.member-row--action:active {
  background: color-mix(in srgb, var(--app-ink) 5%, var(--app-surface));
}

.member-row__body {
  flex: 1;
  min-width: 0;
}

.member-row__name-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  min-width: 0;
}

.member-row__name {
  margin: 0;
  font-size: var(--app-text-lg);
  font-weight: 650;
  letter-spacing: -0.02em;
  color: var(--app-ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-row__role {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-sm);
  font-weight: 450;
  color: var(--app-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-row__chevron {
  flex-shrink: 0;
  color: var(--app-muted);
  opacity: 0.45;
}

.member-sheet__head {
  display: flex;
  align-items: center;
  gap: var(--app-space-3);
  margin-bottom: var(--app-space-5);
}

.member-sheet__head-copy {
  min-width: 0;
}

.member-sheet__title {
  margin: 0;
  font-size: var(--app-text-lg);
  font-weight: 700;
  letter-spacing: -0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.member-sheet__subtitle {
  margin: 0.15rem 0 0;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
}

.member-sheet__roles {
  margin-bottom: var(--app-space-4);
}

.member-sheet__field {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  margin-bottom: var(--app-space-5);
}

.member-sheet__label {
  font-size: var(--app-text-xs);
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.member-sheet__hint {
  font-size: var(--app-text-xs);
  color: var(--app-muted);
}

.member-sheet__actions {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.member-sheet__save,
.member-sheet__remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: var(--app-touch-min);
  border: 0;
  border-radius: var(--app-radius-lg);
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

.member-sheet__save {
  background: var(--app-accent);
  color: var(--app-accent-contrast);
}

.member-sheet__save:disabled,
.member-sheet__remove:disabled {
  opacity: 0.55;
  cursor: wait;
}

.member-sheet__remove {
  background: transparent;
  color: var(--app-destructive);
}
</style>
