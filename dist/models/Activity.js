"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Activity = void 0;
const mongoose_1 = require("mongoose");
const targetSchema = new mongoose_1.Schema({
    type: {
        type: String,
        enum: ['task', 'comment', 'project', 'member'],
        required: true,
    },
    id: { type: mongoose_1.Schema.Types.ObjectId, required: true },
}, { _id: false });
const activitySchema = new mongoose_1.Schema({
    project: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    actor: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
    verb: {
        type: String,
        enum: [
            'created',
            'updated',
            'moved',
            'deleted',
            'commented',
            'member_added',
            'password_reset',
        ],
        required: true,
    },
    target: { type: targetSchema, required: true },
    meta: { type: mongoose_1.Schema.Types.Mixed, default: {} },
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
activitySchema.index({ project: 1, createdAt: -1 });
exports.Activity = (0, mongoose_1.model)('Activity', activitySchema);
//# sourceMappingURL=Activity.js.map