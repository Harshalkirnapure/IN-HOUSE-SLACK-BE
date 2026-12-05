import { z } from 'zod';

/** MongoDB ObjectId as a 24 character hex string. */
export const idSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

export const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  name: z.string().trim().min(1, 'Name is required').max(80),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

/** Redeeming a one-time token an owner issued for a member. */
export const passwordResetRedeemSchema = z.object({
  token: z.string().trim().min(20, 'That reset token is not valid').max(200),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const projectCreateSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  key: z
    .string()
    .trim()
    .min(2, 'Key must be at least 2 characters')
    .max(8, 'Key must be at most 8 characters')
    .regex(/^[A-Za-z0-9]+$/, 'Key must be letters and numbers only')
    .transform((key) => key.toUpperCase()),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value')
    .default('#6366f1'),
});

export const projectMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  role: z.enum(['admin', 'member']).default('member'),
});

/** Changing an existing member's role. Owner is assigned once, at creation. */
export const projectMemberRoleSchema = z.object({
  role: z.enum(['admin', 'member']),
});

export const columnCreateSchema = z.object({
  projectId: idSchema,
  title: z.string().trim().min(1, 'Title is required').max(60),
});

export const columnUpdateSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
  wipLimit: z.number().int().positive().max(99).nullable().optional(),
});

export const taskCreateSchema = z.object({
  projectId: idSchema,
  columnId: idSchema,
  title: z.string().trim().min(1, 'Title is required').max(200),
  description: z.string().max(20_000).default(''),
  assignees: z.array(idSchema).max(20).default([]),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  dueDate: z.string().datetime().nullable().optional(),
  labels: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
});

export const taskUpdateSchema = z.object({
  /** The version the client loaded; a stale value is rejected with 409. */
  version: z.number().int().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(20_000).optional(),
  assignees: z.array(idSchema).max(20).optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  dueDate: z.string().datetime().nullable().optional(),
  labels: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
});

export const taskMoveSchema = z.object({
  columnId: idSchema,
  beforeId: idSchema.nullable().optional(),
  afterId: idSchema.nullable().optional(),
  clientMutationId: z.string().min(1).max(100),
});

export const commentCreateSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(5_000),
  mentions: z.array(idSchema).max(20).default([]),
});

export const listQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ProjectCreateInput = z.infer<typeof projectCreateSchema>;
export type ProjectMemberInput = z.infer<typeof projectMemberSchema>;
export type ProjectMemberRoleInput = z.infer<typeof projectMemberRoleSchema>;
export type ColumnCreateInput = z.infer<typeof columnCreateSchema>;
export type ColumnUpdateInput = z.infer<typeof columnUpdateSchema>;
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;
export type TaskMoveInput = z.infer<typeof taskMoveSchema>;
export type CommentCreateInput = z.infer<typeof commentCreateSchema>;
export type ListQueryInput = z.infer<typeof listQuerySchema>;
