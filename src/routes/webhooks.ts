import { Router } from 'express';

const router = Router();

/**
 * Reserved for the v2 inbound webhook surface (GitHub, CI, ...). Registered so
 * the URL shape is stable, but every call is explicitly unimplemented.
 */
router.all('*', (_req, res) => {
  res.status(501).json({
    error: 'not_implemented',
    message: 'Inbound webhooks arrive in a later release',
  });
});

export default router;
