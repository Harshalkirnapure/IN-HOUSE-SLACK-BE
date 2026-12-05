import { Schema, model, type Model, Types } from 'mongoose';

import type { ProjectRole } from '@teamflow/shared';

export type { ProjectRole };

export interface ProjectMemberAttrs {
  user: Types.ObjectId;
  role: ProjectRole;
}

export interface ProjectAttrs {
  orgId: Types.ObjectId;
  name: string;
  key: string;
  color: string;
  members: ProjectMemberAttrs[];
  createdBy: Types.ObjectId;
  createdAt: Date;
}

const memberSchema = new Schema<ProjectMemberAttrs>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    role: {
      type: String,
      enum: ['owner', 'admin', 'member'],
      default: 'member',
      required: true,
    },
  },
  { _id: false },
);

const projectSchema = new Schema<ProjectAttrs>(
  {
    orgId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    key: { type: String, required: true, trim: true, uppercase: true, maxlength: 8 },
    color: { type: String, required: true, default: '#6366f1' },
    members: { type: [memberSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

projectSchema.index({ 'members.user': 1 });
projectSchema.index({ orgId: 1, key: 1 }, { unique: true });

export const Project = model<ProjectAttrs>('Project', projectSchema);
export type ProjectModel = Model<ProjectAttrs>;
