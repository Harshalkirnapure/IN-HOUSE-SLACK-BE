"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.issuePasswordReset = issuePasswordReset;
exports.claimPasswordReset = claimPasswordReset;
exports.endUserSessions = endUserSessions;
exports.clearPasswordResets = clearPasswordResets;
const node_crypto_1 = require("node:crypto");
const config_1 = require("../config");
const PasswordReset_1 = require("../models/PasswordReset");
const User_1 = require("../models/User");
function hashToken(token) {
    return (0, node_crypto_1.createHash)('sha256').update(token).digest('hex');
}
/**
 * Issues a single-use reset token for a user. Any earlier unused token for that
 * user is dropped, so a handover that went to the wrong place cannot be replayed
 * after a fresh one is issued.
 */
async function issuePasswordReset(userId, issuedBy, project) {
    const token = (0, node_crypto_1.randomBytes)(32).toString('base64url');
    const expiresAt = new Date(Date.now() + config_1.config.RESET_TOKEN_TTL_MS);
    await PasswordReset_1.PasswordReset.deleteMany({ user: userId, usedAt: null });
    await PasswordReset_1.PasswordReset.create({
        user: userId,
        tokenHash: hashToken(token),
        expiresAt,
        issuedBy,
        project,
    });
    return { token, expiresAt };
}
/**
 * Claims a token atomically. Two requests presenting the same token race on this
 * update, so only one can ever get a user id back.
 */
async function claimPasswordReset(token) {
    const claimed = await PasswordReset_1.PasswordReset.findOneAndUpdate({ tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: new Date() } }, { $set: { usedAt: new Date() } }, { new: true });
    return claimed ? String(claimed.user) : null;
}
/**
 * Ends every existing session for the user: the refresh-token version moves on
 * and the grace window is closed, so no outstanding cookie or replay can renew.
 * Access tokens are stateless and live out their (short) TTL.
 */
async function endUserSessions(userId) {
    await User_1.User.updateOne({ _id: userId }, { $inc: { refreshTokenVersion: 1 }, $set: { refreshGraceUntil: null } });
}
/** Clears outstanding tokens for a user once one has been redeemed. */
async function clearPasswordResets(userId) {
    await PasswordReset_1.PasswordReset.deleteMany({ user: userId });
}
//# sourceMappingURL=passwordReset.js.map