import { Router, type Response } from 'express';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';

import { loginSchema, passwordResetRedeemSchema, registerSchema } from '@teamflow/shared';

import { config } from '../config';
import { requireAuth } from '../middleware/auth';
import { asyncHandler, HttpError } from '../middleware/error';
import { rateLimit } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { User } from '../models/User';
import {
  claimPasswordReset,
  clearPasswordResets,
  endUserSessions,
} from '../services/passwordReset';

const router = Router();

// Credential endpoints are the brute-force surface: rate limited per IP.
router.use(rateLimit({ windowMs: 60_000, max: config.AUTH_RATE_MAX }));

const REFRESH_COOKIE = 'tf_refresh';
const REFRESH_COOKIE_PATH = '/api/auth';
const REFRESH_COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

interface RefreshPayload extends JwtPayload {
  sub?: string;
  ver?: number;
}

function signAccessToken(userId: string): string {
  // Config values are validated duration strings ("15m", "7d"); the cast is the
  // one interop point with jsonwebtoken's ms-typed expiresIn.
  const options: SignOptions = {
    expiresIn: config.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign({ sub: userId }, config.JWT_SECRET, options);
}

function signRefreshToken(userId: string, version: number): string {
  const options: SignOptions = {
    expiresIn: config.REFRESH_TOKEN_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign({ sub: userId, ver: version }, config.JWT_REFRESH_SECRET, options);
}

function setRefreshCookie(res: Response, token: string): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    path: REFRESH_COOKIE_PATH,
    maxAge: REFRESH_COOKIE_MAX_AGE_MS,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, { path: REFRESH_COOKIE_PATH });
}

function readRefreshToken(cookies: unknown): string | null {
  if (typeof cookies !== 'object' || cookies === null) return null;
  const token = (cookies as Record<string, unknown>)[REFRESH_COOKIE];
  return typeof token === 'string' && token.length > 0 ? token : null;
}

function verifyRefreshToken(token: string): RefreshPayload | null {
  try {
    const payload = jwt.verify(token, config.JWT_REFRESH_SECRET);
    if (typeof payload === 'string') return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Register. Returns the new user plus an access token and sets the rotating
 * refresh cookie.
 */
router.post(
  '/register',
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { email, password, name } = req.body as typeof registerSchema._type;

    const existing = await User.findOne({ email });
    if (existing) {
      throw new HttpError(409, 'email_taken', 'An account with this email already exists');
    }

    // The model's pre-save hook hashes passwordHash.
    const user = await User.create({ email, passwordHash: password, name });

    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.status(201).json({ user, accessToken: signAccessToken(user.id) });
  }),
);

/** Email + password login. */
router.post(
  '/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body as typeof loginSchema._type;

    const user = await User.findOne({ email });
    const passwordMatches = user ? await user.comparePassword(password) : false;

    if (!user || !passwordMatches) {
      throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
    }

    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.json({ user, accessToken: signAccessToken(user.id) });
  }),
);

export type RefreshTokenState = 'current' | 'grace' | 'stale';

/**
 * Classifies a presented refresh-token version. The current version is accepted
 * and rotates; the version it just replaced is accepted only inside the grace
 * window, which covers several tabs presenting the same cookie at once. Older
 * versions are stale, as is anything presented after the window closes.
 */
export function refreshTokenState(
  currentVersion: number,
  graceUntil: Date | null | undefined,
  presentedVersion: number,
  now = Date.now(),
): RefreshTokenState {
  if (presentedVersion === currentVersion) return 'current';
  if (presentedVersion + 1 !== currentVersion) return 'stale';
  return graceUntil && graceUntil.getTime() > now ? 'grace' : 'stale';
}

/**
 * Rotate the refresh token. A tab that loses the rotation race gets a new cookie
 * carrying the version the winner produced, so both tabs end up in sync instead
 * of one of them being signed out. The grace window is opened once, by the
 * rotation itself, and never extended by the losing side.
 */
router.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const token = readRefreshToken(req.cookies);
    if (!token) {
      throw new HttpError(401, 'invalid_refresh', 'Refresh token missing');
    }

    const payload = verifyRefreshToken(token);
    if (!payload?.sub || typeof payload.ver !== 'number') {
      clearRefreshCookie(res);
      throw new HttpError(401, 'invalid_refresh', 'Refresh token is invalid');
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      clearRefreshCookie(res);
      throw new HttpError(401, 'invalid_refresh', 'Refresh token is no longer valid');
    }

    const state = refreshTokenState(user.refreshTokenVersion, user.refreshGraceUntil, payload.ver);

    if (state === 'stale') {
      clearRefreshCookie(res);
      throw new HttpError(401, 'invalid_refresh', 'Refresh token is no longer valid');
    }

    if (state === 'current') {
      user.refreshTokenVersion += 1;
      user.refreshGraceUntil = new Date(Date.now() + config.REFRESH_GRACE_MS);
      await user.save();
    }

    setRefreshCookie(res, signRefreshToken(user.id, user.refreshTokenVersion));
    res.json({ accessToken: signAccessToken(user.id) });
  }),
);

/** Logout clears the cookie and invalidates outstanding refresh tokens. */
router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = readRefreshToken(req.cookies);

    if (token) {
      const payload = verifyRefreshToken(token);
      if (payload?.sub) {
        const user = await User.findById(payload.sub);
        if (user) {
          user.refreshTokenVersion += 1;
          // Logging out must not be undone by the concurrent-refresh grace window.
          user.refreshGraceUntil = null;
          await user.save();
        }
      }
    }

    clearRefreshCookie(res);
    res.status(204).end();
  }),
);

/** Current user for the presented access token. */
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

/**
 * Redeem an owner-issued reset token. The claim is atomic, so a token works
 * exactly once even if two requests present it at the same moment, and every
 * session the account had is dropped along with the new password.
 */
router.post(
  '/reset-password',
  validate(passwordResetRedeemSchema),
  asyncHandler(async (req, res) => {
    const { token, password } = req.body as typeof passwordResetRedeemSchema._type;

    const userId = await claimPasswordReset(token);
    if (!userId) {
      throw new HttpError(400, 'invalid_reset_token', 'That reset token is invalid or expired');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw new HttpError(400, 'invalid_reset_token', 'That reset token is invalid or expired');
    }

    // Assigning the plain text lets the model hook hash it on save.
    user.passwordHash = password;
    await user.save();

    await endUserSessions(user._id);
    await clearPasswordResets(user._id);

    clearRefreshCookie(res);
    res.status(204).end();
  }),
);

export default router;
