"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Task = void 0;
const mongoose_1 = require("mongoose");
const taskSchema = new mongoose_1.Schema({
    project: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    column: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Column', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', maxlength: 20_000 },
    assignees: [{ type: mongoose_1.Schema.Types.ObjectId, ref: 'User' }],
    priority: {
        type: String,
        enum: ['low', 'medium', 'high', 'urgent'],
        default: 'medium',
        required: true,
    },
    dueDate: { type: Date, default: null },
    labels: [{ type: String, trim: true, maxlength: 30 }],
    rank: { type: String, required: true },
    createdBy: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true },
    version: { type: Number, default: 1, required: true },
    dueSoonSentAt: { type: Date, default: null },
}, {
    versionKey: false,
    timestamps: true,
});
taskSchema.index({ column: 1, rank: 1 });
taskSchema.index({ assignees: 1, dueDate: 1 });
taskSchema.index({ project: 1, dueDate: 1 });
taskSchema.index({ dueDate: 1, dueSoonSentAt: 1 });
exports.Task = (0, mongoose_1.model)('Task', taskSchema);
//# sourceMappingURL=Task.js.map