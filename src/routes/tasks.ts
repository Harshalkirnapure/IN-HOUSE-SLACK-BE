import { Router } from 'express';
import { Types } from 'mongoose';

import { taskCreateSchema, taskMoveSchema, taskUpdateSchema } from '@teamflow/shared';

import { isDuplicate, markSeen } from '../lib/clientMutationId';
import {
  assertProjectMember,
  assertProjectRole,
  requireAuth,
  requireUserId,
} from '../middleware/auth';
import { asyncHandler, ConflictError, HttpError } from '../middleware/error';
import { validate, validateIdParam } from '../middleware/validate';
import { Column } from '../models/Column';
import { Task } from '../models/Task';
import { User } from '../models/User';
import { getIO } from '../realtime/io';
import { logActivity, notify } from '../services/notify';
import { rankBetween } from '../services/rank';

const router = Router();

router.use(requireAuth);

const ASSIGNEE_FIELDS = 'name email avatarUrl';

async function actorName(userId: string): Promise<string> {
  const actor = await User.findById(userId).select('name').lean();
  return actor?.name ?? 'A teammate';
}

/** Create a task at the bottom of a column. */
router.post(
  '/',
  validate(taskCreateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { projectId, columnId, title, description, assignees, priority, dueDate, labels } =
      req.body as typeof taskCreateSchema._type;

    await assertProjectMember(userId, projectId);

    const column = await Column.findOne({ _id: columnId, project: projectId });
    if (!column) {
      throw new HttpError(400, 'invalid_column', 'Column does not belong to this project');
    }

    const last = await Task.findOne({ column: columnId }).sort({ rank: -1 });

    const task = await Task.create({
      project: projectId,
      column: columnId,
      title,
      description,
      assignees,
      priority,
      dueDate: dueDate ? new Date(dueDate) : null,
      labels,
      rank: rankBetween(last?.rank ?? null, null),
      createdBy: userId,
      version: 1,
    });

    await task.populate('assignees', ASSIGNEE_FIELDS);

    const originSocketId = req.header('x-socket-id') || undefined;
    getIO()
      .to(`project:${String(task.project)}`)
      .emit('task:created', { task, originSocketId });

    await logActivity({
      project: task.project,
      actor: userId,
      verb: 'created',
      target: { type: 'task', id: task._id },
      meta: { title: task.title },
    });

    const assignedIds = assignees.filter((id) => id !== userId);
    if (assignedIds.length > 0) {
      await notify(assignedIds, 'assigned', {
        taskId: task._id,
        projectId: task.project,
        text: `${await actorName(userId)} assigned you "${task.title}"`,
      });
    }

    res.status(201).json(task);
  }),
);

/**
 * Move a task between ranks/columns; the server owns the authoritative rank.
 *
 * The write is conditional on the placement it is replacing:
 * `{ column, rank }` in the filter. An unrelated edit never blocks a drag, a
 * concurrent move of the same card does, and `$inc` keeps the version
 * monotonic even though the version was read earlier.
 */
router.patch(
  '/:id/move',
  validateIdParam,
  validate(taskMoveSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { columnId, beforeId, afterId, clientMutationId } =
      req.body as typeof taskMoveSchema._type;

    const current = await Task.findById(req.params.id);
    if (!current) {
      throw new HttpError(404, 'not_found', 'Task not found');
    }

    // Authorisation before the replay check, so an outsider learns nothing and
    // cannot probe which mutation ids have already been used.
    await assertProjectMember(userId, current.project);

    if (isDuplicate(clientMutationId)) {
      res.json({ skipped: true });
      return;
    }

    const column = await Column.findOne({ _id: columnId, project: current.project });
    if (!column) {
      throw new HttpError(400, 'invalid_column', 'Column does not belong to this project');
    }

    const [before, after] = await Promise.all([
      beforeId ? Task.findById(beforeId).lean() : Promise.resolve(null),
      afterId ? Task.findById(afterId).lean() : Promise.resolve(null),
    ]);

    const prev = { columnId: String(current.column), rank: current.rank };

    const task = await Task.findOneAndUpdate(
      { _id: current._id, column: current.column, rank: current.rank },
      {
        $set: {
          column: new Types.ObjectId(columnId),
          rank: rankBetween(before?.rank, after?.rank),
        },
        $inc: { version: 1 },
      },
      { new: true, runValidators: true },
    );

    if (!task) {
      const latest = await Task.findById(current._id).populate('assignees', ASSIGNEE_FIELDS);

      if (!latest) {
        throw new HttpError(404, 'not_found', 'Task not found');
      }

      throw new ConflictError('stale_move', 'The card moved while you were dragging it', {
        task: latest,
      });
    }

    await task.populate('assignees', ASSIGNEE_FIELDS);

    const originSocketId = req.header('x-socket-id') || undefined;
    getIO()
      .to(`project:${String(task.project)}`)
      .emit('task:moved', { task, prev, originSocketId });

    // Moves are logged for the feed but deliberately never notify.
    await logActivity({
      project: task.project,
      actor: userId,
      verb: 'moved',
      target: { type: 'task', id: task._id },
      meta: { title: task.title, from: prev, to: { columnId, rank: task.rank } },
    });

    markSeen(clientMutationId);
    res.json({ task, prev, originSocketId });
  }),
);

/**
 * Edit task fields. The client sends the `version` it loaded; the write is
 * conditional on that version so a stale edit cannot land on top of a newer one.
 */
router.patch(
  '/:id',
  validateIdParam,
  validate(taskUpdateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { version, title, description, assignees, priority, dueDate, labels } =
      req.body as typeof taskUpdateSchema._type;

    const current = await Task.findById(req.params.id);

    if (!current) {
      throw new HttpError(404, 'not_found', 'Task not found');
    }

    // Authorisation comes before the version check, so an outsider learns
    // nothing about a task they cannot read.
    await assertProjectMember(userId, current.project);

    const previousAssignees = new Set(current.assignees.map(String));

    const $set: Record<string, unknown> = {};

    if (title !== undefined) $set.title = title;
    if (description !== undefined) $set.description = description;
    if (assignees !== undefined) $set.assignees = assignees;
    if (priority !== undefined) $set.priority = priority;
    if (labels !== undefined) $set.labels = labels;
    if (dueDate !== undefined) {
      const previousDue = current.dueDate ? new Date(current.dueDate).toISOString() : null;
      const nextDue = dueDate ? new Date(dueDate) : null;
      $set.dueDate = nextDue;
      // A new due date earns a fresh due-soon notification.
      if ((nextDue ? nextDue.toISOString() : null) !== previousDue) $set.dueSoonSentAt = null;
    }

    const addedAssignees = (assignees ?? []).filter(
      (id) => !previousAssignees.has(id) && id !== userId,
    );

    if (Object.keys($set).length === 0) {
      // Version-only edit: nothing to write, so nothing to conflict over.
      await current.populate('assignees', ASSIGNEE_FIELDS);
      res.json(current);
      return;
    }

    // The version lives in the filter, so the match and the write are one
    // atomic operation: two clients holding the same version cannot both pass.
    const task = await Task.findOneAndUpdate(
      { _id: current._id, version },
      { $set, $inc: { version: 1 } },
      { new: true, runValidators: true },
    );

    if (!task) {
      const latest = await Task.findById(current._id).populate('assignees', ASSIGNEE_FIELDS);

      if (!latest) {
        throw new HttpError(404, 'not_found', 'Task not found');
      }

      throw new ConflictError('stale_version', 'Task changed since you loaded it', {
        task: latest,
      });
    }

    await task.populate('assignees', ASSIGNEE_FIELDS);

    const originSocketId = req.header('x-socket-id') || undefined;
    getIO()
      .to(`project:${String(task.project)}`)
      .emit('task:updated', { task, originSocketId });

    if (addedAssignees.length > 0) {
      await notify(addedAssignees, 'assigned', {
        taskId: task._id,
        projectId: task.project,
        text: `${await actorName(userId)} assigned you "${task.title}"`,
      });
    }

    res.json(task);
  }),
);

/** Delete a task. Owners and admins only. */
router.delete(
  '/:id',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const task = await Task.findById(req.params.id);

    if (!task) {
      throw new HttpError(404, 'not_found', 'Task not found');
    }

    await assertProjectRole(userId, task.project);
    const title = task.title;
    await task.deleteOne();

    const originSocketId = req.header('x-socket-id') || undefined;
    getIO()
      .to(`project:${String(task.project)}`)
      .emit('task:deleted', { taskId: String(task._id), originSocketId });

    await logActivity({
      project: task.project,
      actor: userId,
      verb: 'deleted',
      target: { type: 'task', id: task._id },
      meta: { title },
    });

    res.status(204).end();
  }),
);

export default router;
