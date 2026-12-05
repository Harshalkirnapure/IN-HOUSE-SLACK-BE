import { Router } from 'express';

import { requireAuth, requireUserId } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { validateIdParam } from '../middleware/validate';
import { Notification } from '../models/Notification';

const router = Router();

router.use(requireAuth);

/** Newest first; `?unread=true` narrows to unread only. */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const unreadOnly = req.query.unread === 'true';

    const notifications = await Notification.find({
      user: userId,
      ...(unreadOnly ? { read: false } : {}),
    })
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(notifications);
  }),
);

router.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const count = await Notification.countDocuments({ user: userId, read: false });
    res.json({ count });
  }),
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    await Notification.updateMany({ user: userId, read: false }, { $set: { read: true } });
    res.status(204).end();
  }),
);

router.post(
  '/:id/read',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);

    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: userId },
      { $set: { read: true } },
      { new: true },
    );

    if (!notification) {
      res.status(404).json({ error: 'not_found', message: 'Notification not found' });
      return;
    }

    res.json(notification);
  }),
);

export default router;
