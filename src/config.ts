import path from 'node:path';

import dotenv from 'dotenv';
import { z } from 'zod';

// The server is started from the monorepo root (`npm run dev -w @teamflow/server`),
// so resolve the env file relative to this package instead of the cwd.
dotenv.config({
  path: path.resolve(__dirname, '..', '.env'),
  // Local shells (and some tooling) export PORT=0; the package .env wins in dev.
  // Tests point at their own database, so there the real environment wins.
  override: process.env.NODE_ENV !== 'test',
});

/** Treat empty strings (common in .env files) as absent so defaults apply. */
const emptyToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const envSchema = z.object({
  NODE_ENV: z.preprocess(
    emptyToUndefined,
    z.enum(['development', 'test', 'production']).default('development'),
  ),
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(4000)),
  MONGO_URL: z.preprocess(
    emptyToUndefined,
    z.string().min(1).default('mongodb://localhost:27017/teamflow'),
  ),
  JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
  JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET is required'),
  CLIENT_URL: z.preprocess(emptyToUndefined, z.string().url().default('http://localhost:5173')),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('7d'),
  /** How long the just-rotated refresh token stays usable, for concurrent tabs. */
  REFRESH_GRACE_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().nonnegative().default(30_000),
  ),
  /** Credential attempts per minute per IP before `/api/auth/*` answers 429. */
  AUTH_RATE_MAX: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(10)),
  /** How long an owner-issued password reset token stays redeemable. */
  RESET_TOKEN_TTL_MS: z.preprocess(
    emptyToUndefined,
    z.coerce
      .number()
      .int()
      .positive()
      .default(30 * 60_000),
  ),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  throw new Error(`Invalid environment configuration:\n${details}`);
}

export const config = parsed.data;

export type AppConfig = typeof config;
