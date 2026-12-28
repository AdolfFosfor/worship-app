<script setup lang="ts">
import { localeTag } from '~~/shared/i18n/locales'
import type { DevAdminMember, DevAdminOverview, DevAdminTeam, DevAdminUser } from '~~/shared/types/devAdmin'
import { formatIsoDate, parseIsoDay } from '~/utils/dates'
import { icons } from '~/utils/icons'

type View = 'teams' | 'users'
type TeamSort = 'activity' | 'songs' | 'members' | 'setlists' | 'newest' | 'name'
type UserSort = 'seen' | 'newest' | 'active' | 'name'

const props = defineProps<{
  overview: DevAdminOverview
  view: View
}>()

const emit = defineEmits<{ open: [view: View] }>()

const auth = useAuthStore()
const workspace = useWorkspaceStore()
const { locale, t, tCount } = useAppLocale()
const { memberRole } = useMemberLabels()
const { showSuccess } = useAppToast()
const { copy } = useClipboard()

const TEAM_SORTS: TeamSort[] = ['activity', 'songs', 'members', 'setlists', 'newest', 'name']
const USER_SORTS: UserSort[] = ['seen', 'newest', 'active', 'name']

const teamSort = ref<TeamSort>('activity')
const userSort = ref<UserSort>('seen')
const onlyTeamless = ref(false)
const teamQuery = ref('')
const userQuery = ref('')
const openTeam = ref<string | null>(null)
const openUser = ref<string | null>(null)

const query = computed({
  get: () => (props.view === 'teams' ? teamQuery.value : userQuery.value),
  set: (value: string) => {
    if (props.view === 'teams') teamQuery.value = value
    else userQuery.value = value
  },
})

const fullDate = computed(
  () => new Intl.DateTimeFormat(localeTag(locale.value), { day: 'numeric', month: 'short', year: 'numeric' }),
)
const relative = computed(
  () => new Intl.RelativeTimeFormat(localeTag(locale.value), { numeric: 'auto', style: 'short' }),
)

function date(iso: string): string {
  return fullDate.value.format(new Date(iso))
}

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 60) return relative.value.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (hours < 24) return relative.value.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (days < 30) return relative.value.format(-days, 'day')
  const months = Math.round(days / 30)
  if (months < 12) return relative.value.format(-months, 'month')
  return relative.value.format(-Math.round(days / 365), 'year')
}

function serviceDay(iso: string): string {
  return new Date().getFullYear() === parseIsoDay(iso).getFullYear()
    ? formatIsoDate(iso, locale.value, 'dayMonth')
    : fullDate.value.format(parseIsoDay(iso))
}

const usersById = computed(() => new Map(props.overview.users.map((user) => [user.id, user])))

const memberships = computed(() => {
  const map = new Map<string, { team: DevAdminTeam; member: DevAdminMember }[]>()
  for (const team of props.overview.teams) {
    for (const member of team.members) {
      const list = map.get(member.userId) ?? []
      list.push({ team, member })
      map.set(member.userId, list)
    }
  }
  return map
})

function userName(user: DevAdminUser | undefined): string {
  return user?.name ?? t('members.guestName')
}

function memberName(member: DevAdminMember): string {
  return member.displayName ?? userName(usersById.value.get(member.userId))
}

function handle(user: DevAdminUser | undefined): string {
  if (!user) return ''
  if (user.username) return `@${user.username}`
  return user.email ?? (user.telegramId ? `ID ${user.telegramId}` : '')
}

function adminNames(team: DevAdminTeam): string {
  return team.members
    .filter((member) => member.role === 'administrator')
    .map(memberName)
    .join(', ')
}

function teamsLine(user: DevAdminUser): string {
  const list = memberships.value.get(user.id)
  if (!list) return t('account.noTeam')
  return list.map(({ team, member }) => `${team.name} · ${memberRole(member)}`).join('; ')
}

const totals = computed(() => {
  const { users, teams } = props.overview
  return [
    { label: t('devMode.teams'), value: teams.length },
    { label: t('devMode.users'), value: users.length },
    { label: t('nav.songs'), value: teams.reduce((sum, team) => sum + team.songCount, 0) },
    { label: t('nav.setlists'), value: teams.reduce((sum, team) => sum + team.setlistCount, 0) },
  ]
})

function needle(value: string) {
  return value.trim().toLowerCase().replace(/^@/, '')
}

function matches(search: string, parts: (string | number | null | undefined)[]) {
  return !search || parts.some((part) => part != null && String(part).toLowerCase().includes(search))
}

function userParts(user: DevAdminUser | undefined) {
  return user ? [user.name, user.username, user.email, user.telegramId, user.id] : []
}

function byName(a: string, b: string) {
  return a.localeCompare(b, localeTag(locale.value))
}

function byDate(a: string | null, b: string | null) {
  return (b ? Date.parse(b) : 0) - (a ? Date.parse(a) : 0)
}

const teams = computed(() => {
  const search = needle(teamQuery.value)
  const list = props.overview.teams.filter((team) =>
    matches(search, [
      team.name,
      team.inviteCode,
      team.id,
      ...team.members.flatMap((member) => [member.displayName, ...userParts(usersById.value.get(member.userId))]),
    ]),
  )
  return list.sort((a, b) => {
    switch (teamSort.value) {
      case 'songs': return b.songCount - a.songCount || byName(a.name, b.name)
      case 'members': return b.members.length - a.members.length || byName(a.name, b.name)
      case 'setlists': return b.setlistCount - a.setlistCount || byName(a.name, b.name)
      case 'newest': return byDate(a.createdAt, b.createdAt)
      case 'name': return byName(a.name, b.name)
      default: return byDate(a.lastActivityAt, b.lastActivityAt)
    }
  })
})

const teamlessCount = computed(() => props.overview.users.filter((user) => !memberships.value.has(user.id)).length)

const users = computed(() => {
  const search = needle(userQuery.value)
  const list = props.overview.users.filter((user) => {
    const joined = memberships.value.get(user.id) ?? []
    if (onlyTeamless.value && joined.length) return false
    return matches(search, [
      ...userParts(user),
      ...joined.flatMap(({ team, member }) => [team.name, member.displayName, member.roleTitle]),
    ])
  })
  const contribution = (user: DevAdminUser) => user.songsCreated + user.setlistsCreated
  return list.sort((a, b) => {
    switch (userSort.value) {
      case 'newest': return byDate(a.createdAt, b.createdAt)
      case 'active': return contribution(b) - contribution(a) || byDate(a.lastSignInAt, b.lastSignInAt)
      case 'name': return byName(userName(a), userName(b))
      default: return byDate(a.lastSignInAt, b.lastSignInAt)
    }
  })
})

async function jump(view: View, id: string) {
  if (view === 'teams') {
    teamQuery.value = ''
    openTeam.value = id
  } else {
    userQuery.value = ''
    onlyTeamless.value = false
    openUser.value = id
  }
  emit('open', view)
  await nextTick()
  document.getElementById(`dev-${view}-${id}`)?.scrollIntoView({ block: 'start' })
}

async function copyValue(value: string) {
  await copy(value)
  showSuccess(t('devMode.copied'), { detail: value, life: 2000 })
}
</script>

<template>
  <div class="dev-admin">
    <dl class="dev-totals app-panel">
      <div v-for="item in totals" :key="item.label" class="dev-totals__item">
        <dd class="dev-totals__value">{{ item.value }}</dd>
        <dt class="dev-totals__label">{{ item.label }}</dt>
      </div>
    </dl>

    <div class="dev-filters">
      <AppSearchInput
        v-model="query"
        :placeholder="view === 'teams' ? t('devMode.searchTeams') : t('devMode.searchUsers')"
      />

      <div v-if="view === 'teams'" class="dev-chips" role="radiogroup" :aria-label="t('devMode.sort')">
        <button
          v-for="key in TEAM_SORTS"
          :key="key"
          type="button"
          class="dev-chip"
          :class="{ 'dev-chip--on': teamSort === key }"
          role="radio"
          :aria-checked="teamSort === key"
          @click="teamSort = key"
        >
          {{ t(`devMode.sort.${key}`) }}
        </button>
      </div>

      <div v-else class="dev-chips">
        <div class="dev-chips__group" role="radiogroup" :aria-label="t('devMode.sort')">
          <button
            v-for="key in USER_SORTS"
            :key="key"
            type="button"
            class="dev-chip"
            :class="{ 'dev-chip--on': userSort === key }"
            role="radio"
            :aria-checked="userSort === key"
            @click="userSort = key"
          >
            {{ t(`devMode.sort.${key}`) }}
          </button>
        </div>
        <button
          v-if="teamlessCount"
          type="button"
          class="dev-chip"
          :class="{ 'dev-chip--on': onlyTeamless }"
          :aria-pressed="onlyTeamless"
          @click="onlyTeamless = !onlyTeamless"
        >
          {{ t('devMode.teamless', { count: teamlessCount }) }}
        </button>
      </div>
    </div>

    <template v-if="view === 'teams'">
      <AppEmptyState v-if="!teams.length" :title="t('common.notFound')" />
      <div v-else class="app-list-cards">
        <article
          v-for="team in teams"
          :id="`dev-teams-${team.id}`"
          :key="team.id"
          class="dev-card"
        >
          <button
            type="button"
            class="dev-card__head dev-team"
            :aria-expanded="openTeam === team.id"
            @click="openTeam = openTeam === team.id ? null : team.id"
          >
            <span class="dev-row">
              <span class="dev-row__body">
                <span class="dev-row__title-line">
                  <span class="dev-row__title">{{ team.name }}</span>
                  <AppPill v-if="workspace.workspace?.id === team.id" tone="muted" size="sm">
                    {{ t('devMode.current') }}
                  </AppPill>
                </span>
                <span class="dev-row__sub">
                  {{ adminNames(team) ? t('devMode.admins', { names: adminNames(team) }) : t('devMode.noAdmin') }}
                </span>
              </span>
              <span class="dev-row__time">{{ ago(team.lastActivityAt) }}</span>
              <AppIcon :name="icons.down" class="dev-chevron" :class="{ 'dev-chevron--up': openTeam === team.id }" />
            </span>
            <span class="dev-stats">
              <span class="dev-stat">
                <AppIcon :name="icons.users" size="0.95rem" />
                {{ tCount('devMode.membersCount', team.members.length) }}
              </span>
              <span class="dev-stat">
                <AppIcon :name="icons.music" size="0.95rem" />
                {{ tCount('setlists.songsCount', team.songCount) }}
              </span>
              <span class="dev-stat">
                <AppIcon :name="icons.playlist" size="0.95rem" />
                {{ tCount('devMode.setlistsCount', team.setlistCount) }}
              </span>
            </span>
          </button>

          <div v-if="openTeam === team.id" class="dev-card__body">
            <dl class="dev-facts">
              <div class="dev-fact">
                <dt>{{ t('devMode.creator') }}</dt>
                <dd>
                  <button
                    v-if="team.createdBy && usersById.has(team.createdBy)"
                    type="button"
                    class="dev-link"
                    @click="jump('users', team.createdBy)"
                  >
                    {{ userName(usersById.get(team.createdBy)) }}
                  </button>
                  <template v-else>—</template>
                </dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.created') }}</dt>
                <dd>{{ date(team.createdAt) }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.lastActivity') }}</dt>
                <dd>{{ date(team.lastActivityAt) }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('nav.setlists') }}</dt>
                <dd>
                  {{
                    t('devMode.setlistSplit', {
                      published: team.publishedSetlistCount,
                      drafts: team.setlistCount - team.publishedSetlistCount,
                    })
                  }}
                </dd>
              </div>
              <div v-if="team.latestServiceDate" class="dev-fact">
                <dt>{{ t('devMode.latestService') }}</dt>
                <dd>{{ serviceDay(team.latestServiceDate) }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('members.displayMode') }}</dt>
                <dd>{{ team.baktishtStyle ? t('members.familiarDisplay') : t('displayMode.advanced') }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.inviteCode') }}</dt>
                <dd>
                  <button type="button" class="dev-link" @click="copyValue(team.inviteCode)">
                    {{ team.inviteCode }}
                    <AppIcon :name="icons.copy" size="0.9rem" />
                  </button>
                </dd>
              </div>
              <div class="dev-fact">
                <dt>ID</dt>
                <dd>
                  <button type="button" class="dev-link" @click="copyValue(team.id)">
                    {{ team.id.slice(0, 8) }}
                    <AppIcon :name="icons.copy" size="0.9rem" />
                  </button>
                </dd>
              </div>
            </dl>

            <p class="dev-subhead">{{ t('members.sectionList') }}</p>
            <p v-if="!team.members.length" class="dev-row__sub">{{ t('members.empty') }}</p>
            <div v-else class="dev-sublist">
              <button
                v-for="member in team.members"
                :key="member.userId"
                type="button"
                class="dev-sub"
                :disabled="!usersById.has(member.userId)"
                @click="jump('users', member.userId)"
              >
                <AppAvatar
                  :name="memberName(member)"
                  :src="usersById.get(member.userId)?.avatarUrl"
                  size="2rem"
                  font-size="var(--app-text-xs)"
                />
                <span class="dev-row__body">
                  <span class="dev-sub__title">{{ memberName(member) }}</span>
                  <span v-if="handle(usersById.get(member.userId))" class="dev-sub__meta">
                    {{ handle(usersById.get(member.userId)) }}
                  </span>
                </span>
                <AppPill :tone="member.role === 'administrator' ? 'accent' : 'muted'" size="sm">
                  {{ memberRole(member) }}
                </AppPill>
              </button>
            </div>
          </div>
        </article>
      </div>
    </template>

    <template v-else>
      <AppEmptyState v-if="!users.length" :title="t('common.notFound')" />
      <div v-else class="app-list-cards">
        <article
          v-for="user in users"
          :id="`dev-users-${user.id}`"
          :key="user.id"
          class="dev-card"
        >
          <button
            type="button"
            class="dev-card__head dev-row"
            :aria-expanded="openUser === user.id"
            @click="openUser = openUser === user.id ? null : user.id"
          >
            <AppAvatar :name="userName(user)" :src="user.avatarUrl" />
            <span class="dev-row__body">
              <span class="dev-row__title-line">
                <span class="dev-row__title">{{ userName(user) }}</span>
                <AppPill v-if="auth.user?.id === user.id" tone="muted" size="sm">{{ t('members.you') }}</AppPill>
              </span>
              <span v-if="handle(user)" class="dev-row__sub">{{ handle(user) }}</span>
              <span class="dev-row__sub dev-row__sub--team">{{ teamsLine(user) }}</span>
            </span>
            <span class="dev-user__aside">
              <span v-if="userSort === 'newest'" class="dev-row__time">{{ ago(user.createdAt) }}</span>
              <span v-else-if="userSort === 'active'" class="dev-row__time">
                {{ user.songsCreated + user.setlistsCreated }}
              </span>
              <span v-else-if="user.lastSignInAt" class="dev-row__time">{{ ago(user.lastSignInAt) }}</span>
              <AppIcon :name="icons.down" class="dev-chevron" :class="{ 'dev-chevron--up': openUser === user.id }" />
            </span>
          </button>

          <div v-if="openUser === user.id" class="dev-card__body">
            <dl class="dev-facts">
              <div v-if="user.username" class="dev-fact">
                <dt>{{ t('settings.telegram') }}</dt>
                <dd>
                  <a
                    class="dev-link"
                    :href="`https://t.me/${user.username}`"
                    target="_blank"
                    rel="noopener noreferrer"
                  >@{{ user.username }}</a>
                </dd>
              </div>
              <div v-if="user.telegramId" class="dev-fact">
                <dt>{{ t('devMode.telegramId') }}</dt>
                <dd>
                  <button type="button" class="dev-link" @click="copyValue(String(user.telegramId))">
                    {{ user.telegramId }}
                    <AppIcon :name="icons.copy" size="0.9rem" />
                  </button>
                </dd>
              </div>
              <div v-if="user.email" class="dev-fact">
                <dt>{{ t('settings.email') }}</dt>
                <dd>
                  <button type="button" class="dev-link" @click="copyValue(user.email)">
                    <span class="dev-link__text">{{ user.email }}</span>
                    <AppIcon :name="icons.copy" size="0.9rem" />
                  </button>
                </dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.registered') }}</dt>
                <dd>{{ date(user.createdAt) }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.lastSignIn') }}</dt>
                <dd>{{ user.lastSignInAt ? date(user.lastSignInAt) : '—' }}</dd>
              </div>
              <div v-if="user.languageCode" class="dev-fact">
                <dt>{{ t('settings.language') }}</dt>
                <dd>{{ user.languageCode.toUpperCase() }}</dd>
              </div>
              <div class="dev-fact">
                <dt>{{ t('devMode.contributions') }}</dt>
                <dd>
                  {{ tCount('setlists.songsCount', user.songsCreated) }},
                  {{ tCount('devMode.setlistsCount', user.setlistsCreated) }}
                </dd>
              </div>
              <div class="dev-fact">
                <dt>ID</dt>
                <dd>
                  <button type="button" class="dev-link" @click="copyValue(user.id)">
                    {{ user.id.slice(0, 8) }}
                    <AppIcon :name="icons.copy" size="0.9rem" />
                  </button>
                </dd>
              </div>
            </dl>

            <p class="dev-subhead">{{ t('devMode.teams') }}</p>
            <p v-if="!memberships.has(user.id)" class="dev-row__sub">{{ t('account.noTeam') }}</p>
            <div v-else class="dev-sublist">
              <button
                v-for="{ team, member } in memberships.get(user.id)"
                :key="team.id"
                type="button"
                class="dev-sub"
                @click="jump('teams', team.id)"
              >
                <span class="dev-row__body">
                  <span class="dev-sub__title">{{ team.name }}</span>
                  <span class="dev-sub__meta">{{ t('devMode.joined', { date: date(member.joinedAt) }) }}</span>
                </span>
                <AppPill :tone="member.role === 'administrator' ? 'accent' : 'muted'" size="sm">
                  {{ memberRole(member) }}
                </AppPill>
                <AppIcon :name="icons.chevronRight" class="dev-chevron" />
              </button>
            </div>
          </div>
        </article>
      </div>
    </template>
  </div>
</template>

<style scoped>
.dev-admin {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-3);
}

.dev-totals {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0;
  padding: var(--app-space-3) var(--app-space-1);
  box-shadow: inset 0 0 0 1px var(--app-border);
}

.dev-totals__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  min-width: 0;
}

.dev-totals__item + .dev-totals__item {
  border-left: 1px solid var(--app-border);
}

.dev-totals__value {
  margin: 0;
  font-size: var(--app-text-xl);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  color: var(--app-ink);
}

.dev-totals__label {
  max-width: 100%;
  overflow: hidden;
  font-size: var(--app-text-2xs);
  color: var(--app-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-filters {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.dev-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.dev-chips__group {
  display: contents;
}

.dev-chip {
  min-height: 1.85rem;
  padding: 0 0.65rem;
  border: 0;
  border-radius: var(--app-control-radius);
  background: var(--app-hover);
  color: var(--app-muted);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 650;
  cursor: pointer;
}

.dev-chip--on {
  background: var(--app-accent-muted);
  color: var(--app-accent-text);
}

.dev-card {
  overflow: hidden;
  border-radius: var(--app-radius);
  background: var(--app-surface);
  box-shadow: inset 0 0 0 1px var(--app-border);
  scroll-margin-top: var(--app-space-3);
}

.dev-card__head {
  width: 100%;
  padding: 0.85rem var(--app-page-inline);
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.dev-card__head:active {
  background: color-mix(in srgb, var(--app-ink) 4%, transparent);
}

.dev-team {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
}

.dev-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  width: 100%;
  min-width: 0;
}

.dev-row > .app-avatar {
  margin-right: 0.25rem;
}

.dev-row__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.1rem;
  min-width: 0;
}

.dev-row__title-line {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  min-width: 0;
}

.dev-row__title,
.dev-sub__title {
  overflow: hidden;
  font-size: var(--app-text-md);
  font-weight: 650;
  letter-spacing: -0.015em;
  color: var(--app-ink);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-sub__title {
  font-size: var(--app-text-sm);
}

.dev-row__sub,
.dev-sub__meta {
  margin: 0;
  overflow: hidden;
  font-size: var(--app-text-sm);
  color: var(--app-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-row__sub--team,
.dev-sub__meta {
  font-size: var(--app-text-xs);
}

.dev-row__time {
  flex-shrink: 0;
  font-size: var(--app-text-xs);
  color: var(--app-muted);
  white-space: nowrap;
}

.dev-user__aside {
  display: flex;
  flex-shrink: 0;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.3rem;
}

.dev-chevron {
  color: var(--app-muted);
  opacity: 0.55;
  transition: transform var(--app-duration) var(--app-ease);
}

.dev-chevron--up {
  transform: rotate(180deg);
}

.dev-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}

.dev-stat {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-height: 1.6rem;
  padding: 0 0.55rem;
  border-radius: var(--app-radius-sm);
  background: var(--app-hover);
  font-size: var(--app-text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--app-ink);
  white-space: nowrap;
}

.dev-stat .app-icon {
  color: var(--app-accent-text);
}

.dev-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  padding: var(--app-space-3) var(--app-page-inline) var(--app-space-3);
  border-top: 1px solid var(--app-border);
}

.dev-facts {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  margin: 0 0 var(--app-space-1);
}

.dev-fact {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--app-space-3);
  font-size: var(--app-text-sm);
}

.dev-fact dt {
  flex-shrink: 0;
  color: var(--app-muted);
}

.dev-fact dd {
  min-width: 0;
  margin: 0;
  font-weight: 600;
  color: var(--app-ink);
  text-align: right;
}

.dev-link {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: var(--app-accent-text);
  font: inherit;
  cursor: pointer;
}

.dev-link__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dev-subhead {
  margin: 0;
  font-size: var(--app-text-xs);
  font-weight: 650;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--app-section-header);
}

.dev-sublist {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.dev-sub {
  display: flex;
  align-items: center;
  gap: var(--app-space-2);
  width: 100%;
  min-height: 2.9rem;
  padding: 0.45rem 0.65rem;
  border: 0;
  border-radius: var(--app-radius-sm);
  background: var(--app-bg);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.dev-sub:active {
  background: var(--app-hover);
}

.dev-sub .app-pill {
  max-width: 45%;
}
</style>
