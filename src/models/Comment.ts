import { Schema, model, type Model, Types } from 'mongoose';

export interface CommentAttrs {
  task: Types.ObjectId;
  author: Types.ObjectId;
  body: string;
  mentions: Types.ObjectId[];
  createdAt: Date;
}

const commentSchema = new Schema<CommentAttrs>(
  {
    task: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 5_000 },
    mentions: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

commentSchema.index({ task: 1, createdAt: 1 });

export const Comment = model<CommentAttrs>('Comment', commentSchema);
export type CommentModel = Model<CommentAttrs>;
