import { Schema, model, type Model, Types } from 'mongoose';

export type ActivityVerb =
  'created' | 'updated' | 'moved' | 'deleted' | 'commented' | 'member_added' | 'password_reset';

export type ActivityTargetType = 'task' | 'comment' | 'project' | 'member';

export interface ActivityTargetAttrs {
  type: ActivityTargetType;
  id: Types.ObjectId;
}

export interface ActivityAttrs {
  project: Types.ObjectId;
  actor: Types.ObjectId;
  verb: ActivityVerb;
  target: ActivityTargetAttrs;
  meta: Record<string, unknown>;
  createdAt: Date;
}

const targetSchema = new Schema<ActivityTargetAttrs>(
  {
    type: {
      type: String,
      enum: ['task', 'comment', 'project', 'member'],
      required: true,
    },
    id: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

const activitySchema = new Schema<ActivityAttrs>(
  {
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    verb: {
      type: String,
      enum: [
        'created',
        'updated',
        'moved',
        'deleted',
        'commented',
        'member_added',
        'password_reset',
      ],
      required: true,
    },
    target: { type: targetSchema, required: true },
    meta: { type: Schema.Types.Mixed, default: {} },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

activitySchema.index({ project: 1, createdAt: -1 });

export const Activity = model<ActivityAttrs>('Activity', activitySchema);
export type ActivityModel = Model<ActivityAttrs>;
