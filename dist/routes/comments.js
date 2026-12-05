"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const shared_1 = require("@teamflow/shared");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Comment_1 = require("../models/Comment");
const Task_1 = require("../models/Task");
const io_1 = require("../realtime/io");
const notify_1 = require("../services/notify");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
const AUTHOR_FIELDS = 'name email avatarUrl';
/** Comments on one task, oldest first. */
router.get('/:id/comments', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const task = await Task_1.Task.findById(req.params.id).select('project');
    if (!task) {
        throw new error_1.HttpError(404, 'not_found', 'Task not found');
    }
    await (0, auth_1.assertProjectMember)(userId, task.project);
    const comments = await Comment_1.Comment.find({ task: task._id })
        .sort({ createdAt: 1 })
        .populate('author', AUTHOR_FIELDS)
        .populate('mentions', AUTHOR_FIELDS);
    res.json(comments);
}));
/** Add a comment: fans out live, logs activity and pings assignees/mentions. */
router.post('/:id/comments', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.commentCreateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { body, mentions } = req.body;
    const task = await Task_1.Task.findById(req.params.id).select('project assignees title');
    if (!task) {
        throw new error_1.HttpError(404, 'not_found', 'Task not found');
    }
    const project = await (0, auth_1.assertProjectMember)(userId, task.project);
    const memberIds = new Set(project.members.map((member) => String(member.user)));
    const mentionedIds = [...new Set(mentions.map(String))].filter((id) => id !== userId && memberIds.has(id));
    const comment = await Comment_1.Comment.create({
        task: task._id,
        author: userId,
        body,
        mentions: mentionedIds,
    });
    await comment.populate('author', AUTHOR_FIELDS);
    await comment.populate('mentions', AUTHOR_FIELDS);
    const originSocketId = req.header('x-socket-id') || undefined;
    (0, io_1.getIO)()
        .to(`project:${String(task.project)}`)
        .emit('comment:new', { comment, originSocketId });
    await (0, notify_1.logActivity)({
        project: task.project,
        actor: userId,
        verb: 'commented',
        target: { type: 'task', id: task._id },
        meta: { title: task.title, commentId: comment._id, preview: body.slice(0, 120) },
    });
    const author = comment.author;
    const base = { taskId: task._id, projectId: task.project, commentId: comment._id };
    const assignees = task.assignees.map(String).filter((id) => id !== userId);
    const mentionOnly = mentionedIds.filter((id) => !assignees.includes(id));
    await (0, notify_1.notify)(assignees, 'comment', {
        ...base,
        text: `${author.name} commented on "${task.title}"`,
    });
    await (0, notify_1.notify)(mentionOnly, 'mention', {
        ...base,
        text: `${author.name} mentioned you on "${task.title}"`,
    });
    res.status(201).json(comment);
}));
exports.default = router;
//# sourceMappingURL=comments.js.map