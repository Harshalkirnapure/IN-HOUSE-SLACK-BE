import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Types } from 'mongoose';

import { canManageProject, ROLE_REQUIRED } from '@teamflow/shared';

import { config } from '../config';
import { HttpError } from './error';
import { Project } from '../models/Project';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function unauthorized(res: Response): void {
  res.status(401).json({ error: 'unauthorized', message: 'Authentication required' });
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    unauthorized(res);
    return;
  }

  const token = header.slice('Bearer '.length).trim();

  try {
    const payload = jwt.verify(token, config.JWT_SECRET);

    if (typeof payload === 'string' || !payload.sub) {
      unauthorized(res);
      return;
    }

    req.userId = payload.sub;
    next();
  } catch {
    unauthorized(res);
  }
}

/** Returns the authenticated user id or throws; for use inside handlers. */
export function requireUserId(req: Request): string {
  if (!req.userId) {
    throw new HttpError(401, 'unauthorized', 'Authentication required');
  }
  return req.userId;
}

/**
 * Loads the project only when the user is one of its members. Non-members get
 * the same 403 as a missing project so ids cannot be probed.
 */
export async function assertProjectMember(
  userId: string | undefined,
  projectId: string | Types.ObjectId,
) {
  if (!userId) {
    throw new HttpError(401, 'unauthorized', 'Authentication required');
  }

  const project = await Project.findOne({ _id: projectId, 'members.user': userId });
  if (!project) {
    throw new HttpError(403, 'forbidden', 'You are not a member of this project');
  }

  return project;
}

/**
 * Loads the project only when the user is an owner or admin of it.
 *
 * A non-member gets the same 403 as `assertProjectMember` so ids cannot be
 * probed; a member who is simply not allowed gets `role_required`, which says
 * the action is restricted, because they can already see the project.
 */
export async function assertProjectRole(
  userId: string | undefined,
  projectId: string | Types.ObjectId,
) {
  const project = await assertProjectMember(userId, projectId);

  if (!canManageProject(project.members, userId)) {
    throw new HttpError(403, ROLE_REQUIRED, 'Only an owner or admin can do that');
  }

  return project;
}
