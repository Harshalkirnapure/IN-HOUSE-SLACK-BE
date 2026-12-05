"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ROLE_REQUIRED = exports.PROJECT_MANAGER_ROLES = void 0;
exports.roleOf = roleOf;
exports.canManageProject = canManageProject;
/** Roles that may change who is in a project and how it is laid out. */
exports.PROJECT_MANAGER_ROLES = ['owner', 'admin'];
/**
 * Error code for a member whose role is too low for the action. A non-member is
 * refused earlier with `forbidden`, the same answer as a project that does not
 * exist, so this code never reveals a project the caller cannot see.
 */
exports.ROLE_REQUIRED = 'role_required';
/** `string` id, a mongoose ObjectId, or a populated user document. */
function memberId(user) {
    if (typeof user === 'string')
        return user;
    const id = user?._id;
    if (id !== undefined && id !== null)
        return String(id);
    // A mongoose ObjectId stringifies to its hex id.
    return String(user);
}
/** The user's role in a project, or null when they are not a member. */
function roleOf(members, userId) {
    if (!userId)
        return null;
    return members.find((member) => memberId(member.user) === userId)?.role ?? null;
}
/** Whether the user may invite people, change the board or delete their work. */
function canManageProject(members, userId) {
    const role = roleOf(members, userId);
    return role !== null && exports.PROJECT_MANAGER_ROLES.includes(role);
}
//# sourceMappingURL=roles.js.map