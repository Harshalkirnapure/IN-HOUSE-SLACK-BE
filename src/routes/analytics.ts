import { Router } from 'express';
import { Types } from 'mongoose';

import { assertProjectMember, requireAuth, requireUserId } from '../middleware/auth';
import { asyncHandler } from '../middleware/error';
import { validateIdParam } from '../middleware/validate';
import { Column } from '../models/Column';
import { Task } from '../models/Task';
import { User } from '../models/User';

const router = Router();

router.use(requireAuth);

interface ColumnCountRow {
  _id: Types.ObjectId;
  count: number;
}

interface AssigneeRow {
  _id: Types.ObjectId;
  open: number;
  overdue: number;
}

interface DayCountRow {
  _id: string;
  count: number;
}

interface AnalyticsFacets {
  perColumn: ColumnCountRow[];
  overdue: { count: number }[];
  upcoming: { count: number }[];
  perAssignee: AssigneeRow[];
  completedLast30d: DayCountRow[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Column counts, overdue/upcoming totals, per-assignee load and completions. */
router.get(
  '/:id/analytics',
  validateIdParam,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    await assertProjectMember(userId, req.params.id);

    const projectId = new Types.ObjectId(req.params.id);

    const columns = await Column.find({ project: projectId }).sort({ rank: 1 }).lean();
    // The right-most column is the "done" bucket for completion stats.
    const lastColumn = columns[columns.length - 1];
    const doneColumns = lastColumn ? [new Types.ObjectId(String(lastColumn._id))] : [];

    const now = new Date();
    const soon = new Date(now.getTime() + 7 * DAY_MS);
    const since = new Date(now.getTime() - 30 * DAY_MS);
    const overdueMatch = { column: { $nin: doneColumns }, dueDate: { $ne: null, $lt: now } };

    const [facets] = await Task.aggregate<AnalyticsFacets>([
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

    const users = await User.find({ _id: { $in: facets.perAssignee.map((row) => row._id) } })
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
  }),
);

export default router;
