"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Comment = void 0;
const mongoose_1 = require("mongoose");
const commentSchema = new mongoose_1.Schema({
    task: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    author: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 5_000 },
    mentions: [{ type: mongoose_1.Schema.Types.ObjectId, ref: 'User' }],
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
commentSchema.index({ task: 1, createdAt: 1 });
exports.Comment = (0, mongoose_1.model)('Comment', commentSchema);
//# sourceMappingURL=Comment.js.map