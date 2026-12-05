"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const shared_1 = require("@teamflow/shared");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Column_1 = require("../models/Column");
const Task_1 = require("../models/Task");
const rank_1 = require("../services/rank");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
/** Append a column to the end of the board. Owners and admins only. */
router.post('/', (0, validate_1.validate)(shared_1.columnCreateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const { projectId, title } = req.body;
    await (0, auth_1.assertProjectRole)(userId, projectId);
    const last = await Column_1.Column.findOne({ project: projectId }).sort({ rank: -1 });
    const column = await Column_1.Column.create({
        project: projectId,
        title,
        rank: (0, rank_1.rankBetween)(last?.rank ?? null, null),
    });
    res.status(201).json(column);
}));
/** Rename a column or set its WIP limit. Owners and admins only. */
router.patch('/:id', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.columnUpdateSchema), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const column = await Column_1.Column.findById(req.params.id);
    if (!column) {
        throw new error_1.HttpError(404, 'not_found', 'Column not found');
    }
    await (0, auth_1.assertProjectRole)(userId, column.project);
    const { title, wipLimit } = req.body;
    if (title !== undefined)
        column.title = title;
    if (wipLimit !== undefined)
        column.wipLimit = wipLimit;
    await column.save();
    res.json(column);
}));
/** Delete a column and the tasks that live in it. Owners and admins only. */
router.delete('/:id', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const column = await Column_1.Column.findById(req.params.id);
    if (!column) {
        throw new error_1.HttpError(404, 'not_found', 'Column not found');
    }
    await (0, auth_1.assertProjectRole)(userId, column.project);
    await Task_1.Task.deleteMany({ column: column._id });
    await column.deleteOne();
    res.status(204).end();
}));
exports.default = router;
//# sourceMappingURL=columns.js.map