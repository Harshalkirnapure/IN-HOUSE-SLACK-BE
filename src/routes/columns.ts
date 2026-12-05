import { Router } from 'express';

import { columnCreateSchema, columnUpdateSchema } from '@teamflow/shared';

import { assertProjectRole, requireAuth, requireUserId } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { validate, validateIdParam } from '../middleware/validate';
import { Column } from '../models/Column';
import { Task } from '../models/Task';
import { rankBetween } from '../services/rank';

const router = Router();

router.use(requireAuth);

/** Append a column to the end of the board. Owners and admins only. */
router.post(
  '/',
  validate(columnCreateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const { projectId, title } = req.body as typeof columnCreateSchema._type;

    await assertProjectRole(userId, projectId);

    const last = await Column.findOne({ project: projectId }).sort({ rank: -1 });
    const column = await Column.create({
      project: projectId,
      title,
      rank: rankBetween(last?.rank ?? null, null),
    });

    res.status(201).json(column);
  }),
);

/** Rename a column or set its WIP limit. Owners and admins only. */
router.patch(
  '/:id',
  validateIdParam,
  validate(columnUpdateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const column = await Column.findById(req.params.id);

    if (!column) {
      throw new HttpError(404, 'not_found', 'Column not found');
    }

    await assertProjectRole(userId, column.project);

    const { title, wipLimit } = req.body as typeof columnUpdateSchema._type;

    if (title !== undefined) column.title = title;
    if (wipLimit !== undefined) column.wipLimit = wipLimit;

    await column.save();
    res.json(column);
  }),
);

/** Delete a column and the tasks that live in it. Owners and admins only. */
router.delete(
  '/:id',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const column = await Column.findById(req.params.id);

    if (!column) {
      throw new HttpError(404, 'not_found', 'Column not found');
    }

    await assertProjectRole(userId, column.project);

    await Task.deleteMany({ column: column._id });
    await column.deleteOne();

    res.status(204).end();
  }),
);

export default router;
