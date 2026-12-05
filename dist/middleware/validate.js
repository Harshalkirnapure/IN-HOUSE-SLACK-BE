"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateIdParam = void 0;
exports.validate = validate;
const error_1 = require("./error");
const OBJECT_ID = /^[a-f0-9]{24}$/i;
/**
 * Every `/:id` route takes an object id. Reject a malformed one before it
 * reaches Mongo, with the same shape the cast-error path would produce.
 */
const validateIdParam = (req, _res, next) => {
    if (!OBJECT_ID.test(req.params.id ?? '')) {
        next(new error_1.HttpError(400, 'invalid_id', 'Invalid identifier'));
        return;
    }
    next();
};
exports.validateIdParam = validateIdParam;
/**
 * Parses one part of the request with a zod schema, replaces it with the parsed
 * value (so defaults and transforms apply) and forwards ZodErrors to the
 * central error handler.
 */
function validate(schema, source = 'body') {
    return (req, _res, next) => {
        const result = schema.safeParse(req[source]);
        if (!result.success) {
            next(result.error);
            return;
        }
        if (source === 'body') {
            req.body = result.data;
        }
        else {
            req.query = result.data;
        }
        next();
    };
}
//# sourceMappingURL=validate.js.map