import { createHash, randomBytes } from 'node:crypto';

import type { Types } from 'mongoose';

import { config } from '../config';
import { PasswordReset } from '../models/PasswordReset';
import { User } from '../models/User';

type IdLike = string | Types.ObjectId;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface IssuedPasswordReset {
  /** The only copy of the raw token that will ever exist. */
  token: string;
  expiresAt: Date;
}

/**
 * Issues a single-use reset token for a user. Any earlier unused token for that
 * user is dropped, so a handover that went to the wrong place cannot be replayed
 * after a fresh one is issued.
 */
export async function issuePasswordReset(
  userId: IdLike,
  issuedBy: IdLike,
  project: IdLike,
): Promise<IssuedPasswordReset> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.RESET_TOKEN_TTL_MS);

  await PasswordReset.deleteMany({ user: userId, usedAt: null });
  await PasswordReset.create({
    user: userId,
    tokenHash: hashToken(token),
    expiresAt,
    issuedBy,
    project,
  });

  return { token, expiresAt };
}

/**
 * Claims a token atomically. Two requests presenting the same token race on this
 * update, so only one can ever get a user id back.
 */
export async function claimPasswordReset(token: string): Promise<string | null> {
  const claimed = await PasswordReset.findOneAndUpdate(
    { tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
    { new: true },
  );

  return claimed ? String(claimed.user) : null;
}

/**
 * Ends every existing session for the user: the refresh-token version moves on
 * and the grace window is closed, so no outstanding cookie or replay can renew.
 * Access tokens are stateless and live out their (short) TTL.
 */
export async function endUserSessions(userId: IdLike): Promise<void> {
  await User.updateOne(
    { _id: userId },
    { $inc: { refreshTokenVersion: 1 }, $set: { refreshGraceUntil: null } },
  );
}

/** Clears outstanding tokens for a user once one has been redeemed. */
export async function clearPasswordResets(userId: IdLike): Promise<void> {
  await PasswordReset.deleteMany({ user: userId });
}
