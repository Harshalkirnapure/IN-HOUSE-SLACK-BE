import { Schema, model, type Model, Types } from 'mongoose';

export interface ColumnAttrs {
  project: Types.ObjectId;
  title: string;
  rank: string;
  wipLimit?: number | null;
  createdAt: Date;
}

const columnSchema = new Schema<ColumnAttrs>(
  {
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    rank: { type: String, required: true },
    wipLimit: { type: Number, default: null, min: 1, max: 99 },
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

columnSchema.index({ project: 1, rank: 1 });

export const Column = model<ColumnAttrs>('Column', columnSchema);
export type ColumnModel = Model<ColumnAttrs>;
