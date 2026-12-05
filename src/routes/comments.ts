import { Router } from 'express';

import { commentCreateSchema } from '@teamflow/shared';

import { assertProjectMember, requireAuth, requireUserId } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { validate, validateIdParam } from '../middleware/validate';
import { Comment } from '../models/Comment';
import { Task } from '../models/Task';
import { getIO } from '../realtime/io';
import { logActivity, notify } from '../services/notify';

const router = Router();

router.use(requireAuth);

const AUTHOR_FIELDS = 'name email avatarUrl';

/** Comments on one task, oldest first. */
router.get(
  '/:id/comments',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);

    const task = await Task.findById(req.params.id).select('project');
    if (!task) {
      throw new HttpError(404, 'not_found', 'Task not found');
    }

    await assertProjectMember(userId, task.project);

    const comments = await Comment.find({ task: task._id })
      .sort({ createdAt: 1 })
      .populate('author', AUTHOR_FIELDS)
      .populate('mentions', AUTHOR_FIELDS);

    res.json(comments);
  }),
);

/** Add a comment: fans out live, logs activity and pings assignees/mentions. */
router.post(
  '/:id/comments',
  validateIdParam,
  validate(commentCreateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { body, mentions } = req.body as typeof commentCreateSchema._type;

    const task = await Task.findById(req.params.id).select('project assignees title');
    if (!task) {
      throw new HttpError(404, 'not_found', 'Task not found');
    }

    const project = await assertProjectMember(userId, task.project);

    const memberIds = new Set(project.members.map((member) => String(member.user)));
    const mentionedIds = [...new Set(mentions.map(String))].filter(
      (id) => id !== userId && memberIds.has(id),
    );

    const comment = await Comment.create({
      task: task._id,
      author: userId,
      body,
      mentions: mentionedIds,
    });

    await comment.populate('author', AUTHOR_FIELDS);
    await comment.populate('mentions', AUTHOR_FIELDS);

    const originSocketId = req.header('x-socket-id') || undefined;
    getIO()
      .to(`project:${String(task.project)}`)
      .emit('comment:new', { comment, originSocketId });

    await logActivity({
      project: task.project,
      actor: userId,
      verb: 'commented',
      target: { type: 'task', id: task._id },
      meta: { title: task.title, commentId: comment._id, preview: body.slice(0, 120) },
    });

    const author = comment.author as unknown as { name: string };
    const base = { taskId: task._id, projectId: task.project, commentId: comment._id };

    const assignees = task.assignees.map(String).filter((id) => id !== userId);
    const mentionOnly = mentionedIds.filter((id) => !assignees.includes(id));

    await notify(assignees, 'comment', {
      ...base,
      text: `${author.name} commented on "${task.title}"`,
    });

    await notify(mentionOnly, 'mention', {
      ...base,
      text: `${author.name} mentioned you on "${task.title}"`,
    });

    res.status(201).json(comment);
  }),
);

export default router;
