import { Schema, model, type Model, Types } from 'mongoose';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface TaskAttrs {
  project: Types.ObjectId;
  column: Types.ObjectId;
  title: string;
  description: string;
  assignees: Types.ObjectId[];
  priority: TaskPriority;
  dueDate?: Date | null;
  labels: string[];
  rank: string;
  createdBy: Types.ObjectId;
  version: number;
  /** Set once the due-soon notification has gone out; cleared when the due date changes. */
  dueSoonSentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const taskSchema = new Schema<TaskAttrs>(
  {
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    column: { type: Schema.Types.ObjectId, ref: 'Column', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 20_000 },
    assignees: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      default: 'medium',
      required: true,
    },
    dueDate: { type: Date, default: null },
    labels: [{ type: String, trim: true, maxlength: 30 }],
    rank: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, default: 1, required: true },
    dueSoonSentAt: { type: Date, default: null },
  },
  {
    versionKey: false,
    timestamps: true,
  },
);

taskSchema.index({ column: 1, rank: 1 });
taskSchema.index({ assignees: 1, dueDate: 1 });
taskSchema.index({ project: 1, dueDate: 1 });
taskSchema.index({ dueDate: 1, dueSoonSentAt: 1 });

export const Task = model<TaskAttrs>('Task', taskSchema);
export type TaskModel = Model<TaskAttrs>;
