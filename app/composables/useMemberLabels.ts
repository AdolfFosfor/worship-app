import type { WorkspaceMember } from '~~/shared/types'

export function useMemberLabels() {
  const auth = useAuthStore()
  const { t } = useAppLocale()

  function isOwnMember(member: Pick<WorkspaceMember, 'userId'>) {
    return member.userId === auth.user?.id
  }

  function memberName(member: Pick<WorkspaceMember, 'userId' | 'displayName'>) {
    if (member.displayName) return member.displayName
    return isOwnMember(member) ? t('members.you') : t('members.guestName')
  }

  function memberRole(member: Pick<WorkspaceMember, 'role' | 'roleTitle'>) {
    return member.roleTitle?.trim() || t(`members.role.${member.role}`)
  }

  return { isOwnMember, memberName, memberRole }
}
