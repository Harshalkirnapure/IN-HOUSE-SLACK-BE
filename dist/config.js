"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.config = void 0;
const node_path_1 = __importDefault(require("node:path"));
const dotenv_1 = __importDefault(require("dotenv"));
const zod_1 = require("zod");
// The server is started from the monorepo root (`npm run dev -w @teamflow/server`),
// so resolve the env file relative to this package instead of the cwd.
dotenv_1.default.config({
    path: node_path_1.default.resolve(__dirname, '..', '.env'),
    // Local shells (and some tooling) export PORT=0; the package .env wins in dev.
    // Tests point at their own database, so there the real environment wins.
    override: process.env.NODE_ENV !== 'test',
});
/** Treat empty strings (common in .env files) as absent so defaults apply. */
const emptyToUndefined = (value) => (value === '' ? undefined : value);
const envSchema = zod_1.z.object({
    NODE_ENV: zod_1.z.preprocess(emptyToUndefined, zod_1.z.enum(['development', 'test', 'production']).default('development')),
    PORT: zod_1.z.preprocess(emptyToUndefined, zod_1.z.coerce.number().int().positive().default(4000)),
    MONGO_URL: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().min(1).default('mongodb://localhost:27017/teamflow')),
    JWT_SECRET: zod_1.z.string().min(1, 'JWT_SECRET is required'),
    JWT_REFRESH_SECRET: zod_1.z.string().min(1, 'JWT_REFRESH_SECRET is required'),
    CLIENT_URL: zod_1.z.preprocess(emptyToUndefined, zod_1.z.string().url().default('http://localhost:5173')),
    ACCESS_TOKEN_TTL: zod_1.z.string().default('15m'),
    REFRESH_TOKEN_TTL: zod_1.z.string().default('7d'),
    /** How long the just-rotated refresh token stays usable, for concurrent tabs. */
    REFRESH_GRACE_MS: zod_1.z.preprocess(emptyToUndefined, zod_1.z.coerce.number().int().nonnegative().default(30_000)),
    /** Credential attempts per minute per IP before `/api/auth/*` answers 429. */
    AUTH_RATE_MAX: zod_1.z.preprocess(emptyToUndefined, zod_1.z.coerce.number().int().positive().default(10)),
    /** How long an owner-issued password reset token stays redeemable. */
    RESET_TOKEN_TTL_MS: zod_1.z.preprocess(emptyToUndefined, zod_1.z.coerce
        .number()
        .int()
        .positive()
        .default(30 * 60_000)),
});
const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
    const details = parsed.error.issues
        .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
        .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
}
exports.config = parsed.data;
//# sourceMappingURL=config.js.map