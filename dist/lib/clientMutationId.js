"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isDuplicate = isDuplicate;
exports.markSeen = markSeen;
const TTL_MS = 60_000;
const seen = new Map();
function prune(now) {
    for (const [key, at] of seen) {
        if (now - at > TTL_MS)
            seen.delete(key);
    }
}
function isDuplicate(clientMutationId) {
    if (!clientMutationId)
        return false;
    const now = Date.now();
    prune(now);
    const at = seen.get(clientMutationId);
    return at !== undefined && now - at <= TTL_MS;
}
function markSeen(clientMutationId) {
    if (!clientMutationId)
        return;
    seen.set(clientMutationId, Date.now());
}
//# sourceMappingURL=clientMutationId.js.map