import { Schema, model, type Types } from 'mongoose';

export interface PasswordResetAttrs {
  user: Types.ObjectId;
  /** SHA-256 of the token. The raw value is shown to the issuer once and never stored. */
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date | null;
  issuedBy: Types.ObjectId;
  /** The project whose activity log records the issue. */
  project: Types.ObjectId;
  createdAt: Date;
}

const passwordResetSchema = new Schema<PasswordResetAttrs>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false },
);

// Housekeeping only: every read also compares expiresAt, because Mongo's sweep
// runs at most once a minute and a stale row must never be redeemable.
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordReset = model<PasswordResetAttrs>('PasswordReset', passwordResetSchema);
