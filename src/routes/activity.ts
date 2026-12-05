import { Router } from 'express';

import { listQuerySchema } from '@teamflow/shared';

import { assertProjectMember, requireAuth, requireUserId } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { validate, validateIdParam } from '../middleware/validate';
import { Activity } from '../models/Activity';

const router = Router();

router.use(requireAuth);

/** Project activity feed, newest first. */
router.get(
  '/:id/activity',
  validateIdParam,
  validate(listQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    await assertProjectMember(userId, req.params.id);

    const { limit } = req.query as unknown as typeof listQuerySchema._type;

    const activity = await Activity.find({ project: req.params.id })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('actor', 'name email avatarUrl');

    res.json(activity);
  }),
);

export default router;
