import { OWNER_DEV_MOCK_USER } from '~~/shared/devMock'
import type { AuthUser } from '~~/shared/types'
import { DEV_SESSION_EMAIL } from '~/utils/devAccount'

export type DevModeTab = 'teams' | 'users' | 'ui'

/** Dev-режим: только локальная сборка и только аккаунт владельца. */
export function hasDevMode(user: AuthUser | null | undefined): boolean {
  if (!import.meta.dev || !user) return false
  if (user.telegramId) return Number(user.telegramId) === OWNER_DEV_MOCK_USER.id
  return user.email?.toLowerCase() === DEV_SESSION_EMAIL
}

export function useDevMode() {
  const auth = useAuthStore()
  const enabled = computed(() => hasDevMode(auth.user))
  const tab = useState<DevModeTab>('dev-mode-tab', () => 'teams')

  return { enabled, tab }
}
