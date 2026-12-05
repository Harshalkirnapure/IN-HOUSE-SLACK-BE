"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rateLimit = rateLimit;
const MAX_KEYS = 1_000;
/**
 * Minimal in-memory fixed-window limiter, keyed by client IP. Good enough for a
 * single API process; a multi-instance deployment would move this to a shared
 * store (and set `trust proxy` so `req.ip` is the real client).
 */
function rateLimit({ windowMs, max }) {
    const hits = new Map();
    return (req, res, next) => {
        const now = Date.now();
        const key = req.ip ?? 'unknown';
        const bucket = hits.get(key);
        if (!bucket || bucket.resetAt <= now) {
            // Prune only when a new window opens, which is also the only path that
            // can grow the map.
            if (hits.size >= MAX_KEYS) {
                for (const [storedKey, stored] of hits) {
                    if (stored.resetAt <= now)
                        hits.delete(storedKey);
                }
            }
            hits.set(key, { count: 1, resetAt: now + windowMs });
            next();
            return;
        }
        if (bucket.count >= max) {
            const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfter));
            res.status(429).json({
                error: 'rate_limited',
                message: `Too many attempts. Try again in ${retryAfter} seconds.`,
            });
            return;
        }
        bucket.count += 1;
        next();
    };
}
//# sourceMappingURL=rateLimit.js.map