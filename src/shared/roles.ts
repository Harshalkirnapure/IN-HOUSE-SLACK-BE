import type { ProjectRole } from './types';

/** A member row as the API returns it, or as mongoose stores it (raw ids). */
export type MemberRow = { user: unknown; role: ProjectRole };

/** Roles that may change who is in a project and how it is laid out. */
export const PROJECT_MANAGER_ROLES: readonly ProjectRole[] = ['owner', 'admin'];

/**
 * Error code for a member whose role is too low for the action. A non-member is
 * refused earlier with `forbidden`, the same answer as a project that does not
 * exist, so this code never reveals a project the caller cannot see.
 */
export const ROLE_REQUIRED = 'role_required';

/** `string` id, a mongoose ObjectId, or a populated user document. */
function memberId(user: unknown): string {
  if (typeof user === 'string') return user;

  const id = (user as { _id?: unknown } | null)?._id;
  if (id !== undefined && id !== null) return String(id);

  // A mongoose ObjectId stringifies to its hex id.
  return String(user);
}

/** The user's role in a project, or null when they are not a member. */
export function roleOf(
  members: readonly MemberRow[],
  userId: string | null | undefined,
): ProjectRole | null {
  if (!userId) return null;

  return members.find((member) => memberId(member.user) === userId)?.role ?? null;
}

/** Whether the user may invite people, change the board or delete their work. */
export function canManageProject(
  members: readonly MemberRow[],
  userId: string | null | undefined,
): boolean {
  const role = roleOf(members, userId);
  return role !== null && PROJECT_MANAGER_ROLES.includes(role);
}
