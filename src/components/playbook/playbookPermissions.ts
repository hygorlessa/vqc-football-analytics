import type { TeamMembership } from '../../../server/types/football';

/**
 * Roles that may create, edit, archive or install plays. Mirrors PLAYBOOK_STUDIO_WRITE_ROLES in server/routes/api.ts, which stays
 * the authority (it answers 403 to anyone else); this only keeps the screen from offering buttons that cannot work.
 * A test keeps the two lists identical.
 */
export const PLAYBOOK_WRITE_ROLES: readonly TeamMembership['role'][] = ['HEAD_COACH', 'COORDINATOR'];

export function canEditPlaybook(membership: Pick<TeamMembership, 'role' | 'status'> | null | undefined): boolean {
  return Boolean(membership) && membership!.status === 'ACTIVE' && PLAYBOOK_WRITE_ROLES.includes(membership!.role);
}
