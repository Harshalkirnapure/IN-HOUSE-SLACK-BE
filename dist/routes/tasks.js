"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mongoose_1 = require("mongoose");
const shared_1 = require("@teamflow/shared");
const clientMutationId_1 = require("../lib/clientMutationId");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Column_1 = require("../models/Column");
const Task_1 = require("../models/Task");
const User_1 = require("../models/User");
const io_1 = require("../realtime/io");
const notify_1 = require("../services/notify");
const rank_1 = require("../services/rank");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
const ASSIGNEE_FIELDS = 'name email avatarUrl';
async function actorName(userId) {
    const actor = await User_1.User.findById(userId).select('name').lean();
    return actor?.name ?? 'A teammate';
}
/** Create a task at the bottom of a column. */
router.post('/', (0, validate_1.validate)(shared_1.taskCreateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { projectId, columnId, title, description, assignees, priority, dueDate, labels } = req.body;
    await (0, auth_1.assertProjectMember)(userId, projectId);
    const column = await Column_1.Column.findOne({ _id: columnId, project: projectId });
    if (!column) {
        throw new error_1.HttpError(400, 'invalid_column', 'Column does not belong to this project');
    }
    const last = await Task_1.Task.findOne({ column: columnId }).sort({ rank: -1 });
    const task = await Task_1.Task.create({
        project: projectId,
        column: columnId,
        title,
        description,
        assignees,
        priority,
        dueDate: dueDate ? new Date(dueDate) : null,
        labels,
        rank: (0, rank_1.rankBetween)(last?.rank ?? null, null),
        createdBy: userId,
        version: 1,
    });
    await task.populate('assignees', ASSIGNEE_FIELDS);
    const originSocketId = req.header('x-socket-id') || undefined;
    (0, io_1.getIO)()
        .to(`project:${String(task.project)}`)
        .emit('task:created', { task, originSocketId });
    await (0, notify_1.logActivity)({
        project: task.project,
        actor: userId,
        verb: 'created',
        target: { type: 'task', id: task._id },
        meta: { title: task.title },
    });
    const assignedIds = assignees.filter((id) => id !== userId);
    if (assignedIds.length > 0) {
        await (0, notify_1.notify)(assignedIds, 'assigned', {
            taskId: task._id,
            projectId: task.project,
            text: `${await actorName(userId)} assigned you "${task.title}"`,
        });
    }
    res.status(201).json(task);
}));
/**
 * Move a task between ranks/columns; the server owns the authoritative rank.
 *
 * The write is conditional on the placement it is replacing:
 * `{ column, rank }` in the filter. An unrelated edit never blocks a drag, a
 * concurrent move of the same card does, and `$inc` keeps the version
 * monotonic even though the version was read earlier.
 */
router.patch('/:id/move', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.taskMoveSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { columnId, beforeId, afterId, clientMutationId } = req.body;
    const current = await Task_1.Task.findById(req.params.id);
    if (!current) {
        throw new error_1.HttpError(404, 'not_found', 'Task not found');
    }
    // Authorisation before the replay check, so an outsider learns nothing and
    // cannot probe which mutation ids have already been used.
    await (0, auth_1.assertProjectMember)(userId, current.project);
    if ((0, clientMutationId_1.isDuplicate)(clientMutationId)) {
        res.json({ skipped: true });
        return;
    }
    const column = await Column_1.Column.findOne({ _id: columnId, project: current.project });
    if (!column) {
        throw new error_1.HttpError(400, 'invalid_column', 'Column does not belong to this project');
    }
    const [before, after] = await Promise.all([
        beforeId ? Task_1.Task.findById(beforeId).lean() : Promise.resolve(null),
        afterId ? Task_1.Task.findById(afterId).lean() : Promise.resolve(null),
    ]);
    const prev = { columnId: String(current.column), rank: current.rank };
    const task = await Task_1.Task.findOneAndUpdate({ _id: current._id, column: current.column, rank: current.rank }, {
        $set: {
            column: new mongoose_1.Types.ObjectId(columnId),
            rank: (0, rank_1.rankBetween)(before?.rank, after?.rank),
        },
        $inc: { version: 1 },
    }, { new: true, runValidators: true });
    if (!task) {
        const latest = await Task_1.Task.findById(current._id).populate('assignees', ASSIGNEE_FIELDS);
        if (!latest) {
            throw new error_1.HttpError(404, 'not_found', 'Task not found');
        }
        throw new error_1.ConflictError('stale_move', 'The card moved while you were dragging it', {
            task: latest,
        });
    }
    await task.populate('assignees', ASSIGNEE_FIELDS);
    const originSocketId = req.header('x-socket-id') || undefined;
    (0, io_1.getIO)()
        .to(`project:${String(task.project)}`)
        .emit('task:moved', { task, prev, originSocketId });
    // Moves are logged for the feed but deliberately never notify.
    await (0, notify_1.logActivity)({
        project: task.project,
        actor: userId,
        verb: 'moved',
        target: { type: 'task', id: task._id },
        meta: { title: task.title, from: prev, to: { columnId, rank: task.rank } },
    });
    (0, clientMutationId_1.markSeen)(clientMutationId);
    res.json({ task, prev, originSocketId });
}));
/**
 * Edit task fields. The client sends the `version` it loaded; the write is
 * conditional on that version so a stale edit cannot land on top of a newer one.
 */
router.patch('/:id', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.taskUpdateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { version, title, description, assignees, priority, dueDate, labels } = req.body;
    const current = await Task_1.Task.findById(req.params.id);
    if (!current) {
        throw new error_1.HttpError(404, 'not_found', 'Task not found');
    }
    // Authorisation comes before the version check, so an outsider learns
    // nothing about a task they cannot read.
    await (0, auth_1.assertProjectMember)(userId, current.project);
    const previousAssignees = new Set(current.assignees.map(String));
    const $set = {};
    if (title !== undefined)
        $set.title = title;
    if (description !== undefined)
        $set.description = description;
    if (assignees !== undefined)
        $set.assignees = assignees;
    if (priority !== undefined)
        $set.priority = priority;
    if (labels !== undefined)
        $set.labels = labels;
    if (dueDate !== undefined) {
        const previousDue = current.dueDate ? new Date(current.dueDate).toISOString() : null;
        const nextDue = dueDate ? new Date(dueDate) : null;
        $set.dueDate = nextDue;
        // A new due date earns a fresh due-soon notification.
        if ((nextDue ? nextDue.toISOString() : null) !== previousDue)
            $set.dueSoonSentAt = null;
    }
    const addedAssignees = (assignees ?? []).filter((id) => !previousAssignees.has(id) && id !== userId);
    if (Object.keys($set).length === 0) {
        // Version-only edit: nothing to write, so nothing to conflict over.
        await current.populate('assignees', ASSIGNEE_FIELDS);
        res.json(current);
        return;
    }
    // The version lives in the filter, so the match and the write are one
    // atomic operation: two clients holding the same version cannot both pass.
    const task = await Task_1.Task.findOneAndUpdate({ _id: current._id, version }, { $set, $inc: { version: 1 } }, { new: true, runValidators: true });
    if (!task) {
        const latest = await Task_1.Task.findById(current._id).populate('assignees', ASSIGNEE_FIELDS);
        if (!latest) {
            throw new error_1.HttpError(404, 'not_found', 'Task not found');
        }
        throw new error_1.ConflictError('stale_version', 'Task changed since you loaded it', {
            task: latest,
        });
    }
    await task.populate('assignees', ASSIGNEE_FIELDS);
    const originSocketId = req.header('x-socket-id') || undefined;
    (0, io_1.getIO)()
        .to(`project:${String(task.project)}`)
        .emit('task:updated', { task, originSocketId });
    if (addedAssignees.length > 0) {
        await (0, notify_1.notify)(addedAssignees, 'assigned', {
            taskId: task._id,
            projectId: task.project,
            text: `${await actorName(userId)} assigned you "${task.title}"`,
        });
    }
    res.json(task);
}));
/** Delete a task. Owners and admins only. */
router.delete('/:id', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const task = await Task_1.Task.findById(req.params.id);
    if (!task) {
        throw new error_1.HttpError(404, 'not_found', 'Task not found');
    }
    await (0, auth_1.assertProjectRole)(userId, task.project);
    const title = task.title;
    await task.deleteOne();
    const originSocketId = req.header('x-socket-id') || undefined;
    (0, io_1.getIO)()
        .to(`project:${String(task.project)}`)
        .emit('task:deleted', { taskId: String(task._id), originSocketId });
    await (0, notify_1.logActivity)({
        project: task.project,
        actor: userId,
        verb: 'deleted',
        target: { type: 'task', id: task._id },
        meta: { title },
    });
    res.status(204).end();
}));
exports.default = router;
//# sourceMappingURL=tasks.js.map