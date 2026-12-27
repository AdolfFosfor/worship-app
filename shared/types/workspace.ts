import type { EntityId, IsoDateTime, Timestamps } from './common'

export type MemberRole = 'administrator' | 'worship_leader' | 'musician'

export interface Workspace extends Timestamps {
  id: EntityId
  name: string
  inviteCode: string
  /** «Привычное отображение»: песни показываются простым текстом с аккордами. */
  baktishtStyle?: boolean
  createdBy: EntityId | null
}

export interface WorkspaceMember {
  id: EntityId
  workspaceId: EntityId
  userId: EntityId
  role: MemberRole
  /** Кастомный титул поверх роли (обычно для worship_leader). */
  roleTitle: string | null
  displayName: string | null
  avatarUrl: string | null
  /** Создатель команды уже выбрал отображение песен в одноразовом окне. */
  displayModePromptSeen?: boolean
  createdAt: IsoDateTime
}

export function canManageSetlists(role: MemberRole | null | undefined): boolean {
  return role === 'administrator' || role === 'worship_leader'
}
