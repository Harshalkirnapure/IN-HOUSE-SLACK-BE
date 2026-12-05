"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mongoose_1 = require("mongoose");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Column_1 = require("../models/Column");
const Task_1 = require("../models/Task");
const User_1 = require("../models/User");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
const DAY_MS = 24 * 60 * 60 * 1000;
/** Column counts, overdue/upcoming totals, per-assignee load and completions. */
router.get('/:id/analytics', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    await (0, auth_1.assertProjectMember)(userId, req.params.id);
    const projectId = new mongoose_1.Types.ObjectId(req.params.id);
    const columns = await Column_1.Column.find({ project: projectId }).sort({ rank: 1 }).lean();
    // The right-most column is the "done" bucket for completion stats.
    const lastColumn = columns[columns.length - 1];
    const doneColumns = lastColumn ? [new mongoose_1.Types.ObjectId(String(lastColumn._id))] : [];
    const now = new Date();
    const soon = new Date(now.getTime() + 7 * DAY_MS);
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const overdueMatch = { column: { $nin: doneColumns }, dueDate: { $ne: null, $lt: now } };
    const [facets] = await Task_1.Task.aggregate([
        { $match: { project: projectId } },
        {
            $facet: {
                perColumn: [{ $group: { _id: '$column', count: { $sum: 1 } } }],
                overdue: [{ $match: overdueMatch }, { $count: 'count' }],
                upcoming: [
                    { $match: { dueDate: { $ne: null, $gte: now, $lte: soon } } },
                    { $count: 'count' },
                ],
                perAssignee: [
                    { $unwind: '$assignees' },
                    {
                        $group: {
                            _id: '$assignees',
                            open: { $sum: { $cond: [{ $in: ['$column', doneColumns] }, 0, 1] } },
                            overdue: {
                                $sum: {
                                    $cond: [
                                        {
                                            $and: [
                                                { $not: [{ $in: ['$column', doneColumns] }] },
                                                { $ne: ['$dueDate', null] },
                                                { $lt: ['$dueDate', now] },
                                            ],
                                        },
                                        1,
                                        0,
                                    ],
                                },
                            },
                        },
                    },
                    { $sort: { open: -1 } },
                ],
                completedLast30d: [
                    { $match: { column: { $in: doneColumns }, updatedAt: { $gte: since } } },
                    {
                        $group: {
                            _id: { $dateToString: { format: '%Y-%m-%d', date: '$updatedAt' } },
                            count: { $sum: 1 },
                        },
                    },
                    { $sort: { _id: 1 } },
                ],
            },
        },
    ]);
    const users = await User_1.User.find({ _id: { $in: facets.perAssignee.map((row) => row._id) } })
        .select('name')
        .lean();
    const names = new Map(users.map((user) => [String(user._id), user.name]));
    res.json({
        perColumn: columns.map((column) => ({
            columnId: String(column._id),
            title: column.title,
            count: facets.perColumn.find((row) => String(row._id) === String(column._id))?.count ?? 0,
        })),
        overdue: facets.overdue[0]?.count ?? 0,
        upcoming: facets.upcoming[0]?.count ?? 0,
        perAssignee: facets.perAssignee.map((row) => ({
            userId: String(row._id),
            name: names.get(String(row._id)) ?? 'Unknown',
            open: row.open,
            overdue: row.overdue,
        })),
        completedLast30d: facets.completedLast30d.map((row) => ({
            date: row._id,
            count: row.count,
        })),
    });
}));
exports.default = router;
//# sourceMappingURL=analytics.js.map