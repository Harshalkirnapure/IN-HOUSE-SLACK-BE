import { Router } from 'express';

import { requireAuth } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { User } from '../models/User';

const router = Router();

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) {
      throw new HttpError(401, 'unauthorized', 'Account no longer exists');
    }

    res.json({ user });
  }),
);

export default router;
