import { Schema, model, type Model, Types } from 'mongoose';

export interface OrganizationAttrs {
  name: string;
  owner: Types.ObjectId;
  members: Types.ObjectId[];
  createdAt: Date;
}

const organizationSchema = new Schema<OrganizationAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
  },
);

export const Organization = model<OrganizationAttrs>('Organization', organizationSchema);
export type OrganizationModel = Model<OrganizationAttrs>;
