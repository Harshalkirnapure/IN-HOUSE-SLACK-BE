import { Schema, model, type Model, Types } from 'mongoose';

export type NotificationKind = 'assigned' | 'mention' | 'due_soon' | 'comment';

export interface NotificationPayloadAttrs {
  taskId?: Types.ObjectId | null;
  projectId?: Types.ObjectId | null;
  commentId?: Types.ObjectId | null;
  text?: string;
}

export interface NotificationAttrs {
  user: Types.ObjectId;
  type: NotificationKind;
  payload: NotificationPayloadAttrs;
  read: boolean;
  createdAt: Date;
}

const payloadSchema = new Schema<NotificationPayloadAttrs>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task' },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project' },
    commentId: { type: Schema.Types.ObjectId, ref: 'Comment' },
    text: { type: String, maxlength: 300 },
  },
  { _id: false },
);

const notificationSchema = new Schema<NotificationAttrs>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: ['assigned', 'mention', 'due_soon', 'comment'],
      required: true,
    },
    payload: { type: payloadSchema, default: () => ({}) },
    read: { type: Boolean, default: false, required: true },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

notificationSchema.index({ user: 1, read: 1, createdAt: -1 });

export const Notification = model<NotificationAttrs>('Notification', notificationSchema);
export type NotificationModel = Model<NotificationAttrs>;
