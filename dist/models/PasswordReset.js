"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PasswordReset = void 0;
const mongoose_1 = require("mongoose");
const passwordResetSchema = new mongoose_1.Schema({
    user: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    issuedBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
    project: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Project', required: true },
    createdAt: { type: Date, default: Date.now },
}, { versionKey: false });
// Housekeeping only: every read also compares expiresAt, because Mongo's sweep
// runs at most once a minute and a stale row must never be redeemable.
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
exports.PasswordReset = (0, mongoose_1.model)('PasswordReset', passwordResetSchema);
//# sourceMappingURL=PasswordReset.js.map