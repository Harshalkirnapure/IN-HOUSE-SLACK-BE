"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listQuerySchema = exports.commentCreateSchema = exports.taskMoveSchema = exports.taskUpdateSchema = exports.taskCreateSchema = exports.columnUpdateSchema = exports.columnCreateSchema = exports.projectMemberRoleSchema = exports.projectMemberSchema = exports.projectCreateSchema = exports.passwordResetRedeemSchema = exports.loginSchema = exports.registerSchema = exports.idSchema = void 0;
const zod_1 = require("zod");
/** MongoDB ObjectId as a 24 character hex string. */
exports.idSchema = zod_1.z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
exports.registerSchema = zod_1.z.object({
    email: zod_1.z.string().trim().toLowerCase().email('Enter a valid email'),
    password: zod_1.z.string().min(8, 'Password must be at least 8 characters').max(128),
    name: zod_1.z.string().trim().min(1, 'Name is required').max(80),
});
exports.loginSchema = zod_1.z.object({
    email: zod_1.z.string().trim().toLowerCase().email('Enter a valid email'),
    password: zod_1.z.string().min(1, 'Password is required'),
});
/** Redeeming a one-time token an owner issued for a member. */
exports.passwordResetRedeemSchema = zod_1.z.object({
    token: zod_1.z.string().trim().min(20, 'That reset token is not valid').max(200),
    password: zod_1.z.string().min(8, 'Password must be at least 8 characters').max(128),
});
exports.projectCreateSchema = zod_1.z.object({
    name: zod_1.z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
    key: zod_1.z
        .string()
        .trim()
        .min(2, 'Key must be at least 2 characters')
        .max(8, 'Key must be at most 8 characters')
        .regex(/^[A-Za-z0-9]+$/, 'Key must be letters and numbers only')
        .transform((key) => key.toUpperCase()),
    color: zod_1.z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value')
        .default('#6366f1'),
});
exports.projectMemberSchema = zod_1.z.object({
    email: zod_1.z.string().trim().toLowerCase().email('Enter a valid email'),
    role: zod_1.z.enum(['admin', 'member']).default('member'),
});
/** Changing an existing member's role. Owner is assigned once, at creation. */
exports.projectMemberRoleSchema = zod_1.z.object({
    role: zod_1.z.enum(['admin', 'member']),
});
exports.columnCreateSchema = zod_1.z.object({
    projectId: exports.idSchema,
    title: zod_1.z.string().trim().min(1, 'Title is required').max(60),
});
exports.columnUpdateSchema = zod_1.z.object({
    title: zod_1.z.string().trim().min(1).max(60).optional(),
    wipLimit: zod_1.z.number().int().positive().max(99).nullable().optional(),
});
exports.taskCreateSchema = zod_1.z.object({
    projectId: exports.idSchema,
    columnId: exports.idSchema,
    title: zod_1.z.string().trim().min(1, 'Title is required').max(200),
    description: zod_1.z.string().max(20_000).default(''),
    assignees: zod_1.z.array(exports.idSchema).max(20).default([]),
    priority: zod_1.z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    dueDate: zod_1.z.string().datetime().nullable().optional(),
    labels: zod_1.z.array(zod_1.z.string().trim().min(1).max(30)).max(10).default([]),
});
exports.taskUpdateSchema = zod_1.z.object({
    /** The version the client loaded; a stale value is rejected with 409. */
    version: zod_1.z.number().int().min(1),
    title: zod_1.z.string().trim().min(1).max(200).optional(),
    description: zod_1.z.string().max(20_000).optional(),
    assignees: zod_1.z.array(exports.idSchema).max(20).optional(),
    priority: zod_1.z.enum(['low', 'medium', 'high', 'urgent']).optional(),
    dueDate: zod_1.z.string().datetime().nullable().optional(),
    labels: zod_1.z.array(zod_1.z.string().trim().min(1).max(30)).max(10).optional(),
});
exports.taskMoveSchema = zod_1.z.object({
    columnId: exports.idSchema,
    beforeId: exports.idSchema.nullable().optional(),
    afterId: exports.idSchema.nullable().optional(),
    clientMutationId: zod_1.z.string().min(1).max(100),
});
exports.commentCreateSchema = zod_1.z.object({
    body: zod_1.z.string().trim().min(1, 'Comment cannot be empty').max(5_000),
    mentions: zod_1.z.array(exports.idSchema).max(20).default([]),
});
exports.listQuerySchema = zod_1.z.object({
    limit: zod_1.z.coerce.number().int().min(1).max(100).default(50),
});
//# sourceMappingURL=schemas.js.map