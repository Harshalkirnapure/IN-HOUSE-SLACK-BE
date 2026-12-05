"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.User = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const mongoose_1 = require("mongoose");
const userSchema = new mongoose_1.Schema({
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
        index: true,
    },
    // Stores the bcrypt hash. Routes assign the plain password and the
    // pre-save hook hashes it, so a hash is never written twice.
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    avatarUrl: { type: String, default: null },
    refreshTokenVersion: { type: Number, default: 0, required: true },
    refreshGraceUntil: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
}, {
    versionKey: false,
    toJSON: {
        transform: (_doc, ret) => {
            delete ret.passwordHash;
            delete ret.refreshTokenVersion;
            delete ret.refreshGraceUntil;
            return ret;
        },
    },
});
userSchema.pre('save', async function hashPassword(next) {
    if (!this.isModified('passwordHash')) {
        next();
        return;
    }
    try {
        const salt = await bcryptjs_1.default.genSalt(10);
        this.passwordHash = await bcryptjs_1.default.hash(this.passwordHash, salt);
        next();
    }
    catch (error) {
        next(error);
    }
});
userSchema.methods.comparePassword = function comparePassword(candidate) {
    return bcryptjs_1.default.compare(candidate, this.passwordHash);
};
exports.User = (0, mongoose_1.model)('User', userSchema);
//# sourceMappingURL=User.js.map