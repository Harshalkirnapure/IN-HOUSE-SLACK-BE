import { Router } from 'express';
import { Types, type HydratedDocument } from 'mongoose';

import {
  projectCreateSchema,
  projectMemberRoleSchema,
  projectMemberSchema,
} from '@teamflow/shared';

import {
  assertProjectMember,
  assertProjectRole,
  requireAuth,
  requireUserId,
} from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { validate, validateIdParam } from '../middleware/validate';
import { Column } from '../models/Column';
import { Organization } from '../models/Organization';
import { Project, type ProjectAttrs } from '../models/Project';
import { Task } from '../models/Task';
import { User } from '../models/User';
import { broadcastProjectMembers, evictUserFromProject, getIO } from '../realtime/io';
import { logActivity } from '../services/notify';
import { issuePasswordReset } from '../services/passwordReset';
import { rankBetween } from '../services/rank';

const router = Router();

router.use(requireAuth);

/**
 * A member id from the path, rejected when it is malformed or the caller's own
 * row: managing yourself would be a second way to do what leave does.
 */
function managerTargetId(raw: string, requesterId: string): string {
  if (!Types.ObjectId.isValid(raw)) {
    throw new HttpError(400, 'invalid_id', 'Invalid identifier');
  }

  if (raw === requesterId) {
    throw new HttpError(400, 'self_manage', 'You cannot manage your own membership');
  }

  return raw;
}

/**
 * Drop a membership and the task assignments that went with it. The assignee
 * cleanup is broadcast per task so every open board drops the departed member
 * from its cards; the membership itself is published by the caller.
 */
async function dropMembership(
  project: HydratedDocument<ProjectAttrs>,
  userId: string,
): Promise<void> {
  const index = project.members.findIndex((entry) => String(entry.user) === userId);
  if (index >= 0) project.members.splice(index, 1);
  await project.save();

  const affected = await Task.find({ project: project._id, assignees: userId }).distinct('_id');
  if (affected.length === 0) return;

  await Task.updateMany({ _id: { $in: affected } }, { $pull: { assignees: userId } });

  const tasks = await Task.find({ _id: { $in: affected } }).populate(
    'assignees',
    'name email avatarUrl',
  );

  for (const task of tasks) {
    getIO()
      .to(`project:${String(project._id)}`)
      .emit('task:updated', { task });
  }
}

/** Tell the room, then evict the sockets that just lost access. */
async function publishMembership(
  project: HydratedDocument<ProjectAttrs>,
  removedUserId?: string,
): Promise<HydratedDocument<ProjectAttrs>> {
  await project.populate('members.user', 'name email avatarUrl');
  broadcastProjectMembers(project, removedUserId);

  if (removedUserId) {
    evictUserFromProject(String(project._id), removedUserId);
  }

  return project;
}

/** Projects the current user belongs to. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const projects = await Project.find({ 'members.user': userId })
      .sort({ createdAt: -1 })
      .populate('members.user', 'name email avatarUrl');

    res.json(projects);
  }),
);

/** Create a project plus its three default columns. */
router.post(
  '/',
  validate(projectCreateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { name, key, color } = req.body as typeof projectCreateSchema._type;

    const user = await User.findById(userId);
    if (!user) {
      throw new HttpError(401, 'unauthorized', 'Account no longer exists');
    }

    let organization = await Organization.findOne({ owner: user._id });
    if (!organization) {
      organization = await Organization.create({
        name: `${user.name}'s workspace`,
        owner: user._id,
        members: [user._id],
      });
    }

    const duplicate = await Project.findOne({ orgId: organization._id, key });
    if (duplicate) {
      throw new HttpError(409, 'key_taken', 'A project with that key already exists');
    }

    const project = await Project.create({
      orgId: organization._id,
      name,
      key,
      color,
      createdBy: user._id,
      members: [{ user: user._id, role: 'owner' }],
    });

    const first = rankBetween(null, null);
    const second = rankBetween(first, null);
    const third = rankBetween(second, null);

    await Column.insertMany([
      { project: project._id, title: 'To Do', rank: first },
      { project: project._id, title: 'In Progress', rank: second },
      { project: project._id, title: 'Done', rank: third },
    ]);

    await project.populate('members.user', 'name email avatarUrl');
    res.status(201).json(project);
  }),
);

/** Single project, member-guarded. */
router.get(
  '/:id',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    await assertProjectMember(userId, req.params.id);

    const project = await Project.findById(req.params.id).populate(
      'members.user',
      'name email avatarUrl',
    );

    if (!project) {
      throw new HttpError(404, 'not_found', 'Project not found');
    }

    res.json(project);
  }),
);

/** Columns and tasks for the board in one request. */
router.get(
  '/:id/board',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    await assertProjectMember(userId, req.params.id);

    const [columns, tasks] = await Promise.all([
      Column.find({ project: req.params.id }).sort({ rank: 1 }),
      Task.find({ project: req.params.id })
        .sort({ column: 1, rank: 1 })
        .populate('assignees', 'name email avatarUrl'),
    ]);

    res.json({ columns, tasks });
  }),
);

/** Invite an existing account to the project. Owners and admins only. */
router.post(
  '/:id/members',
  validateIdParam,
  validate(projectMemberSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const project = await assertProjectRole(userId, req.params.id);

    const { email, role } = req.body as typeof projectMemberSchema._type;

    const invitee = await User.findOne({ email });
    if (!invitee) {
      throw new HttpError(404, 'user_not_found', 'No account uses that email yet');
    }

    const alreadyMember = project.members.some(
      (member) => String(member.user) === String(invitee._id),
    );

    if (!alreadyMember) {
      project.members.push({ user: invitee._id, role });
      await project.save();
    }

    await publishMembership(project);
    res.json(project);
  }),
);

/**
 * Change a member's role. Owner/admin only; the owner's role is fixed at
 * creation and nobody re-roles themselves (that would only lose their own
 * access).
 */
router.patch(
  '/:id/members/:userId',
  validateIdParam,
  validate(projectMemberRoleSchema),
  asyncHandler(async (req, res) => {
    const requesterId = requireUserId(req);
    const project = await assertProjectRole(requesterId, req.params.id);
    const targetId = managerTargetId(req.params.userId, requesterId);

    const member = project.members.find((entry) => String(entry.user) === targetId);
    if (!member) {
      throw new HttpError(404, 'not_found', 'That user is not a member of this project');
    }

    if (member.role === 'owner') {
      throw new HttpError(400, 'owner_locked', "The project owner's role cannot be changed");
    }

    member.role = (req.body as typeof projectMemberRoleSchema._type).role;
    await project.save();

    await publishMembership(project);
    res.json(project);
  }),
);

/** Remove a member from the project. Owner/admin only, never the owner. */
router.delete(
  '/:id/members/:userId',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const requesterId = requireUserId(req);
    const project = await assertProjectRole(requesterId, req.params.id);
    const targetId = managerTargetId(req.params.userId, requesterId);

    const member = project.members.find((entry) => String(entry.user) === targetId);
    if (!member) {
      throw new HttpError(404, 'not_found', 'That user is not a member of this project');
    }

    if (member.role === 'owner') {
      throw new HttpError(400, 'owner_locked', 'The project owner cannot be removed');
    }

    await dropMembership(project, targetId);
    await publishMembership(project, targetId);

    res.status(204).end();
  }),
);

/** Leave a project. Any member may, except the owner, who would orphan it. */
router.post(
  '/:id/leave',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const project = await assertProjectMember(userId, req.params.id);

    const member = project.members.find((entry) => String(entry.user) === userId);
    if (member?.role === 'owner') {
      throw new HttpError(400, 'owner_locked', 'The project owner cannot leave the project');
    }

    await dropMembership(project, userId);
    await publishMembership(project, userId);

    res.status(204).end();
  }),
);

/**
 * Owner/admin-issued password reset: a one-time token, shown here and never
 * again, that lets one member set a new password. Nothing secret is read back
 * out of the account, and the issuer can only reach people already in the project.
 */
router.post(
  '/:id/members/:userId/reset-password',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const requesterId = requireUserId(req);
    const project = await assertProjectRole(requesterId, req.params.id);

    const { userId } = req.params;
    if (!Types.ObjectId.isValid(userId)) {
      throw new HttpError(400, 'invalid_id', 'Invalid identifier');
    }

    if (userId === requesterId) {
      throw new HttpError(400, 'self_reset', 'Use your own account to change your password');
    }

    const member = project.members.find((entry) => String(entry.user) === userId);
    if (!member) {
      throw new HttpError(404, 'not_found', 'That user is not a member of this project');
    }

    const target = await User.findById(userId).select('name email avatarUrl');
    if (!target) {
      throw new HttpError(404, 'not_found', 'That user is not a member of this project');
    }

    const { token, expiresAt } = await issuePasswordReset(userId, requesterId, project._id);

    await logActivity({
      project: project._id,
      actor: requesterId,
      verb: 'password_reset',
      target: { type: 'member', id: userId },
      meta: { name: target.name, email: target.email },
    });

    res.status(201).json({ token, expiresAt, user: target });
  }),
);

export default router;
