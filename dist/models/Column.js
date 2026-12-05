"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Column = void 0;
const mongoose_1 = require("mongoose");
const columnSchema = new mongoose_1.Schema({
    project: { type: mongoose_1.Schema.Types.ObjectId, ref: 'Project', required: true },
    title: { type: String, required: true, trim: true, maxlength: 60 },
    rank: { type: String, required: true },
    wipLimit: { type: Number, default: null, min: 1, max: 99 },
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
columnSchema.index({ project: 1, rank: 1 });
exports.Column = (0, mongoose_1.model)('Column', columnSchema);
//# sourceMappingURL=Column.js.map