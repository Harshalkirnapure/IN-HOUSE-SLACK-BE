import type { Types } from 'mongoose';

import { Activity, type ActivityTargetAttrs, type ActivityVerb } from '../models/Activity';
import {
  Notification,
  type NotificationKind,
  type NotificationPayloadAttrs,
} from '../models/Notification';
import { getIO } from '../realtime/io';

type IdLike = string | Types.ObjectId;

export type NotifyTarget = Omit<ActivityTargetAttrs, 'id'> & { id: IdLike };

/**
 * Stores one notification per recipient and pushes it to each user room, so a
 * user with several tabs sees the same ping everywhere.
 */
export async function notify(
  userIds: IdLike[],
  type: NotificationKind,
  payload: NotificationPayloadAttrs,
): Promise<void> {
  const unique = [...new Set(userIds.map(String))];
  if (unique.length === 0) return;

  const docs = await Notification.insertMany(
    unique.map((user) => ({ user, type, payload, read: false })),
  );

  const io = getIO();
  for (const notification of docs) {
    io.to(`user:${String(notification.user)}`).emit('notification:new', { notification });
  }
}

export interface LogActivityArgs {
  project: IdLike;
  actor: IdLike;
  verb: ActivityVerb;
  target: NotifyTarget;
  meta?: Record<string, unknown>;
}

/** Appends to the project activity log and fans it out to the project room. */
export async function logActivity({
  project,
  actor,
  verb,
  target,
  meta = {},
}: LogActivityArgs): Promise<void> {
  const activity = await Activity.create({
    project,
    actor,
    verb,
    target,
    meta,
  });

  await activity.populate('actor', 'name email avatarUrl');

  getIO()
    .to(`project:${String(project)}`)
    .emit('activity:new', { activity });
}
