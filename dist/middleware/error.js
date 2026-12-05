"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorHandler = exports.notFoundHandler = exports.ConflictError = exports.HttpError = void 0;
exports.asyncHandler = asyncHandler;
const mongoose_1 = __importDefault(require("mongoose"));
const zod_1 = require("zod");
/** Express 4 does not catch rejected promises, so wrap async handlers. */
function asyncHandler(handler) {
    return (req, res, next) => {
        void Promise.resolve(handler(req, res, next)).catch(next);
    };
}
class HttpError extends Error {
    status;
    code;
    /** Extra fields merged into the JSON body, e.g. the winning document. */
    details;
    constructor(status, code, message, details) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
exports.HttpError = HttpError;
/**
 * A write lost an optimistic-concurrency race. The body carries the current
 * document so the caller can show it or retry against it.
 */
class ConflictError extends HttpError {
    constructor(code, message, details) {
        super(409, code, message, details);
        this.name = 'ConflictError';
    }
}
exports.ConflictError = ConflictError;
const notFoundHandler = (_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'Route not found' });
};
exports.notFoundHandler = notFoundHandler;
function isDuplicateKeyError(error) {
    return (typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000);
}
const errorHandler = (err, _req, res, next) => {
    if (res.headersSent) {
        next(err);
        return;
    }
    if (err instanceof zod_1.ZodError) {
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
        const type = err.type;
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
    if (err instanceof mongoose_1.default.Error.CastError) {
        res.status(400).json({ error: 'invalid_id', message: 'Invalid identifier' });
        return;
    }
    console.error('[server] unhandled error', err);
    res.status(500).json({ error: 'internal_error', message: 'Something went wrong' });
};
exports.errorHandler = errorHandler;
//# sourceMappingURL=error.js.map