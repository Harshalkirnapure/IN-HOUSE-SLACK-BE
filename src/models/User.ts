import bcrypt from 'bcryptjs';
import { Schema, model, type Model } from 'mongoose';

export interface UserAttrs {
  email: string;
  passwordHash: string;
  name: string;
  avatarUrl?: string | null;
  refreshTokenVersion: number;
  /**
   * Deadline until which the previous refresh-token version is still accepted.
   * Set when the version rotates, cleared on logout, so two tabs refreshing at
   * the same instant do not sign each other out.
   */
  refreshGraceUntil?: Date | null;
  createdAt: Date;
}

export interface UserMethods {
  comparePassword(candidate: string): Promise<boolean>;
}

export type UserModelType = Model<UserAttrs, Record<string, never>, UserMethods>;

const userSchema = new Schema<UserAttrs, UserModelType, UserMethods>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    // Stores the bcrypt hash. Routes assign the plain password and the
    // pre-save hook hashes it, so a hash is never written twice.
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    avatarUrl: { type: String, default: null },
    refreshTokenVersion: { type: Number, default: 0, required: true },
    refreshGraceUntil: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  {
    versionKey: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.passwordHash;
        delete ret.refreshTokenVersion;
        delete ret.refreshGraceUntil;
        return ret;
      },
    },
  },
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('passwordHash')) {
    next();
    return;
  }

  try {
    const salt = await bcrypt.genSalt(10);
    this.passwordHash = await bcrypt.hash(this.passwordHash, salt);
    next();
  } catch (error) {
    next(error as Error);
  }
});

userSchema.methods.comparePassword = function comparePassword(candidate: string): Promise<boolean> {
  return bcrypt.compare(candidate, this.passwordHash);
};

export const User = model<UserAttrs, UserModelType>('User', userSchema);
