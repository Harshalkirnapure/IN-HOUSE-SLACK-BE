"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Organization = void 0;
const mongoose_1 = require("mongoose");
const organizationSchema = new mongoose_1.Schema({
    name: { type: String, required: true, trim: true, maxlength: 80 },
    owner: { type: mongoose_1.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: [{ type: mongoose_1.Schema.Types.ObjectId, ref: 'User' }],
}, {
    versionKey: false,
    timestamps: { createdAt: true, updatedAt: false },
});
exports.Organization = (0, mongoose_1.model)('Organization', organizationSchema);
//# sourceMappingURL=Organization.js.map