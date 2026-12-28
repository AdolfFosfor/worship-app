import type { MemberRole } from './workspace'

export interface DevAdminUser {
  id: string
  name: string | null
  username: string | null
  telegramId: number | null
  email: string | null
  avatarUrl: string | null
  languageCode: string | null
  createdAt: string
  lastSignInAt: string | null
  songsCreated: number
  setlistsCreated: number
}

export interface DevAdminMember {
  userId: string
  role: MemberRole
  roleTitle: string | null
  displayName: string | null
  joinedAt: string
}

export interface DevAdminTeam {
  id: string
  name: string
  inviteCode: string
  baktishtStyle: boolean
  createdBy: string | null
  createdAt: string
  lastActivityAt: string
  songCount: number
  setlistCount: number
  publishedSetlistCount: number
  /** Самая поздняя дата служения среди сет-листов (`YYYY-MM-DD`). */
  latestServiceDate: string | null
  members: DevAdminMember[]
}

export interface DevAdminOverview {
  users: DevAdminUser[]
  teams: DevAdminTeam[]
}
