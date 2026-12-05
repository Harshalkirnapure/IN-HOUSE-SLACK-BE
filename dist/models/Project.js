"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Project = void 0;
const mongoose_1 = require("mongoose");
const memberSchema = new mongoose_1.Schema({
    user: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
    role: {
        type: String,
        enum: ['owner', 'admin', 'member'],
        default: 'member',
        required: true,
    },
}, { _id: false });
const projectSchema = new mongoose_1.Schema({
    orgId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Organization', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    key: { type: String, required: true, trim: true, uppercase: true, maxlength: 8 },
    color: { type: String, required: true, default: '#6366f1' },
    members: { type: [memberSchema], default: [] },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
projectSchema.index({ 'members.user': 1 });
projectSchema.index({ orgId: 1, key: 1 }, { unique: true });
exports.Project = (0, mongoose_1.model)('Project', projectSchema);
//# sourceMappingURL=Project.js.map