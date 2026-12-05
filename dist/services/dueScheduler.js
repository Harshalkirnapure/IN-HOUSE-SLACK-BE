"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DUE_SCAN_INTERVAL_MS = void 0;
exports.scanDueSoon = scanDueSoon;
exports.startDueScheduler = startDueScheduler;
const Task_1 = require("../models/Task");
const notify_1 = require("./notify");
const HORIZON_MS = 24 * 60 * 60 * 1000;
exports.DUE_SCAN_INTERVAL_MS = 5 * 60 * 1000;
/**
 * Notifies the assignees of every task due in the next 24 hours that has not
 * been announced yet. `dueSoonSentAt` debounces repeated scans (and is cleared
 * when the due date changes).
 */
async function scanDueSoon(now = new Date()) {
    const horizon = new Date(now.getTime() + HORIZON_MS);
    const tasks = await Task_1.Task.find({
        dueDate: { $ne: null, $gt: now, $lte: horizon },
        dueSoonSentAt: null,
    }).select('title project assignees dueDate');
    let notified = 0;
    for (const task of tasks) {
        if (!task.assignees.length || !task.dueDate)
            continue;
        const due = task.dueDate.toISOString();
        await (0, notify_1.notify)(task.assignees, 'due_soon', {
            taskId: task._id,
            projectId: task.project,
            text: `"${task.title}" is due ${due}`,
        });
        task.dueSoonSentAt = now;
        await task.save();
        notified += 1;
    }
    return notified;
}
/** Runs an immediate scan, then every five minutes for the process lifetime. */
function startDueScheduler() {
    const run = () => {
        void scanDueSoon()
            .then((count) => {
            if (count > 0)
                console.log(`[due] notified ${count} task(s) due soon`);
        })
            .catch((error) => {
            console.error('[due] scan failed', error);
        });
    };
    const timer = setInterval(run, exports.DUE_SCAN_INTERVAL_MS);
    // Never keep the process alive just for the scheduler.
    timer.unref();
    run();
    return timer;
}
//# sourceMappingURL=dueScheduler.js.map