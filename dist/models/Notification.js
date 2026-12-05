"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Notification = void 0;
const mongoose_1 = require("mongoose");
const payloadSchema = new mongoose_1.Schema({
    taskId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Task' },
    projectId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Project' },
    commentId: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Comment' },
    text: { type: String, maxlength: 300 },
}, { _id: false });
const notificationSchema = new mongoose_1.Schema({
    user: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
        type: String,
        enum: ['assigned', 'mention', 'due_soon', 'comment'],
        required: true,
    },
    payload: { type: payloadSchema, default: () => ({}) },
    read: { type: Boolean, default: false, required: true },
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
notificationSchema.index({ user: 1, read: 1, createdAt: -1 });
exports.Notification = (0, mongoose_1.model)('Notification', notificationSchema);
//# sourceMappingURL=Notification.js.map