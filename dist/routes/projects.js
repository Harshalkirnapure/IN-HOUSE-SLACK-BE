"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mongoose_1 = require("mongoose");
const shared_1 = require("@teamflow/shared");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Column_1 = require("../models/Column");
const Organization_1 = require("../models/Organization");
const Project_1 = require("../models/Project");
const Task_1 = require("../models/Task");
const User_1 = require("../models/User");
const io_1 = require("../realtime/io");
const notify_1 = require("../services/notify");
const passwordReset_1 = require("../services/passwordReset");
const rank_1 = require("../services/rank");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
/**
 * A member id from the path, rejected when it is malformed or the caller's own
 * row: managing yourself would be a second way to do what leave does.
 */
function managerTargetId(raw, requesterId) {
    if (!mongoose_1.Types.ObjectId.isValid(raw)) {
        throw new error_1.HttpError(400, 'invalid_id', 'Invalid identifier');
    }
    if (raw === requesterId) {
        throw new error_1.HttpError(400, 'self_manage', 'You cannot manage your own membership');
    }
    return raw;
}
/**
 * Drop a membership and the task assignments that went with it. The assignee
 * cleanup is broadcast per task so every open board drops the departed member
 * from its cards; the membership itself is published by the caller.
 */
async function dropMembership(project, userId) {
    const index = project.members.findIndex((entry) => String(entry.user) === userId);
    if (index >= 0)
        project.members.splice(index, 1);
    await project.save();
    const affected = await Task_1.Task.find({ project: project._id, assignees: userId }).distinct('_id');
    if (affected.length === 0)
        return;
    await Task_1.Task.updateMany({ _id: { $in: affected } }, { $pull: { assignees: userId } });
    const tasks = await Task_1.Task.find({ _id: { $in: affected } }).populate('assignees', 'name email avatarUrl');
    for (const task of tasks) {
        (0, io_1.getIO)()
            .to(`project:${String(project._id)}`)
            .emit('task:updated', { task });
    }
}
/** Tell the room, then evict the sockets that just lost access. */
async function publishMembership(project, removedUserId) {
    await project.populate('members.user', 'name email avatarUrl');
    (0, io_1.broadcastProjectMembers)(project, removedUserId);
    if (removedUserId) {
        (0, io_1.evictUserFromProject)(String(project._id), removedUserId);
    }
    return project;
}
/** Projects the current user belongs to. */
router.get('/', (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const projects = await Project_1.Project.find({ 'members.user': userId })
        .sort({ createdAt: -1 })
        .populate('members.user', 'name email avatarUrl');
    res.json(projects);
}));
/** Create a project plus its three default columns. */
router.post('/', (0, validate_1.validate)(shared_1.projectCreateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { name, key, color } = req.body;
    const user = await User_1.User.findById(userId);
    if (!user) {
        throw new error_1.HttpError(401, 'unauthorized', 'Account no longer exists');
    }
    let organization = await Organization_1.Organization.findOne({ owner: user._id });
    if (!organization) {
        organization = await Organization_1.Organization.create({
            name: `${user.name}'s workspace`,
            owner: user._id,
            members: [user._id],
        });
    }
    const duplicate = await Project_1.Project.findOne({ orgId: organization._id, key });
    if (duplicate) {
        throw new error_1.HttpError(409, 'key_taken', 'A project with that key already exists');
    }
    const project = await Project_1.Project.create({
        orgId: organization._id,
        name,
        key,
        color,
        createdBy: user._id,
        members: [{ user: user._id, role: 'owner' }],
    });
    const first = (0, rank_1.rankBetween)(null, null);
    const second = (0, rank_1.rankBetween)(first, null);
    const third = (0, rank_1.rankBetween)(second, null);
    await Column_1.Column.insertMany([
        { project: project._id, title: 'To Do', rank: first },
        { project: project._id, title: 'In Progress', rank: second },
        { project: project._id, title: 'Done', rank: third },
    ]);
    await project.populate('members.user', 'name email avatarUrl');
    res.status(201).json(project);
}));
/** Single project, member-guarded. */
router.get('/:id', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    await (0, auth_1.assertProjectMember)(userId, req.params.id);
    const project = await Project_1.Project.findById(req.params.id).populate('members.user', 'name email avatarUrl');
    if (!project) {
        throw new error_1.HttpError(404, 'not_found', 'Project not found');
    }
    res.json(project);
}));
/** Columns and tasks for the board in one request. */
router.get('/:id/board', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    await (0, auth_1.assertProjectMember)(userId, req.params.id);
    const [columns, tasks] = await Promise.all([
        Column_1.Column.find({ project: req.params.id }).sort({ rank: 1 }),
        Task_1.Task.find({ project: req.params.id })
            .sort({ column: 1, rank: 1 })
            .populate('assignees', 'name email avatarUrl'),
    ]);
    res.json({ columns, tasks });
}));
/** Invite an existing account to the project. Owners and admins only. */
router.post('/:id/members', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.projectMemberSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const project = await (0, auth_1.assertProjectRole)(userId, req.params.id);
    const { email, role } = req.body;
    const invitee = await User_1.User.findOne({ email });
    if (!invitee) {
        throw new error_1.HttpError(404, 'user_not_found', 'No account uses that email yet');
    }
    const alreadyMember = project.members.some((member) => String(member.user) === String(invitee._id));
    if (!alreadyMember) {
        project.members.push({ user: invitee._id, role });
        await project.save();
    }
    await publishMembership(project);
    res.json(project);
}));
/**
 * Change a member's role. Owner/admin only; the owner's role is fixed at
 * creation and nobody re-roles themselves (that would only lose their own
 * access).
 */
router.patch('/:id/members/:userId', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.projectMemberRoleSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const requesterId = (0, auth_1.requireUserId)(req);
    const project = await (0, auth_1.assertProjectRole)(requesterId, req.params.id);
    const targetId = managerTargetId(req.params.userId, requesterId);
    const member = project.members.find((entry) => String(entry.user) === targetId);
    if (!member) {
        throw new error_1.HttpError(404, 'not_found', 'That user is not a member of this project');
    }
    if (member.role === 'owner') {
        throw new error_1.HttpError(400, 'owner_locked', "The project owner's role cannot be changed");
    }
    member.role = req.body.role;
    await project.save();
    await publishMembership(project);
    res.json(project);
}));
/** Remove a member from the project. Owner/admin only, never the owner. */
router.delete('/:id/members/:userId', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const requesterId = (0, auth_1.requireUserId)(req);
    const project = await (0, auth_1.assertProjectRole)(requesterId, req.params.id);
    const targetId = managerTargetId(req.params.userId, requesterId);
    const member = project.members.find((entry) => String(entry.user) === targetId);
    if (!member) {
        throw new error_1.HttpError(404, 'not_found', 'That user is not a member of this project');
    }
    if (member.role === 'owner') {
        throw new error_1.HttpError(400, 'owner_locked', 'The project owner cannot be removed');
    }
    await dropMembership(project, targetId);
    await publishMembership(project, targetId);
    res.status(204).end();
}));
/** Leave a project. Any member may, except the owner, who would orphan it. */
router.post('/:id/leave', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const project = await (0, auth_1.assertProjectMember)(userId, req.params.id);
    const member = project.members.find((entry) => String(entry.user) === userId);
    if (member?.role === 'owner') {
        throw new error_1.HttpError(400, 'owner_locked', 'The project owner cannot leave the project');
    }
    await dropMembership(project, userId);
    await publishMembership(project, userId);
    res.status(204).end();
}));
/**
 * Owner/admin-issued password reset: a one-time token, shown here and never
 * again, that lets one member set a new password. Nothing secret is read back
 * out of the account, and the issuer can only reach people already in the project.
 */
router.post('/:id/members/:userId/reset-password', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const requesterId = (0, auth_1.requireUserId)(req);
    const project = await (0, auth_1.assertProjectRole)(requesterId, req.params.id);
    const { userId } = req.params;
    if (!mongoose_1.Types.ObjectId.isValid(userId)) {
        throw new error_1.HttpError(400, 'invalid_id', 'Invalid identifier');
    }
    if (userId === requesterId) {
        throw new error_1.HttpError(400, 'self_reset', 'Use your own account to change your password');
    }
    const member = project.members.find((entry) => String(entry.user) === userId);
    if (!member) {
        throw new error_1.HttpError(404, 'not_found', 'That user is not a member of this project');
    }
    const target = await User_1.User.findById(userId).select('name email avatarUrl');
    if (!target) {
        throw new error_1.HttpError(404, 'not_found', 'That user is not a member of this project');
    }
    const { token, expiresAt } = await (0, passwordReset_1.issuePasswordReset)(userId, requesterId, project._id);
    await (0, notify_1.logActivity)({
        project: project._id,
        actor: requesterId,
        verb: 'password_reset',
        target: { type: 'member', id: userId },
        meta: { name: target.name, email: target.email },
    });
    res.status(201).json({ token, expiresAt, user: target });
}));
exports.default = router;
//# sourceMappingURL=projects.js.map