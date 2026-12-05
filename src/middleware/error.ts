import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';

type AsyncRoute = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/** Express 4 does not catch rejected promises, so wrap async handlers. */
export function asyncHandler(handler: AsyncRoute): RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  /** Extra fields merged into the JSON body, e.g. the winning document. */
  readonly details: Record<string, unknown> | undefined;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/**
 * A write lost an optimistic-concurrency race. The body carries the current
 * document so the caller can show it or retry against it.
 */
export class ConflictError extends HttpError {
  constructor(code: string, message: string, details: Record<string, unknown>) {
    super(409, code, message, details);
    this.name = 'ConflictError';
  }
}

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route not found' });
};

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (err instanceof ZodError) {
    res.status(422).json({
      error: 'validation_error',
      message: 'Invalid request',
      issues: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message, ...err.details });
    return;
  }

  // body-parser failures keep the same { error, message } shape as app errors.
  if (typeof err === 'object' && err !== null && 'type' in err) {
    const type = (err as { type?: unknown }).type;

    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload_too_large', message: 'Request body is too large' });
      return;
    }

    if (type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid_json', message: 'Request body is not valid JSON' });
      return;
    }
  }

  if (isDuplicateKeyError(err)) {
    res.status(409).json({ error: 'duplicate_key', message: 'That value is already taken' });
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({ error: 'invalid_id', message: 'Invalid identifier' });
    return;
  }

  console.error('[server] unhandled error', err);

  res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
};
