import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny } from 'zod';

import { HttpError } from './error';

type RequestSource = 'body' | 'query';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * Every `/:id` route takes an object id. Reject a malformed one before it
 * reaches Mongo, with the same shape the cast-error path would produce.
 */
export const validateIdParam: RequestHandler = (req, _res, next) => {
  if (!OBJECT_ID.test(req.params.id ?? '')) {
    next(new HttpError(400, 'invalid_id', 'Invalid identifier'));
    return;
  }

  next();
};

/**
 * Parses one part of the request with a zod schema, replaces it with the parsed
 * value (so defaults and transforms apply) and forwards ZodErrors to the
 * central error handler.
 */
export function validate(schema: ZodTypeAny, source: RequestSource = 'body'): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      next(result.error);
      return;
    }

    if (source === 'body') {
      req.body = result.data;
    } else {
      (req as Request & { query: unknown }).query = result.data;
    }

    next();
  };
}
