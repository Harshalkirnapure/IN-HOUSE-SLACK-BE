import { Task } from '../models/Task';
import { notify } from './notify';

const HORIZON_MS = 24 * 60 * 60 * 1000;
export const DUE_SCAN_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Notifies the assignees of every task due in the next 24 hours that has not
 * been announced yet. `dueSoonSentAt` debounces repeated scans (and is cleared
 * when the due date changes).
 */
export async function scanDueSoon(now: Date = new Date()): Promise<number> {
  const horizon = new Date(now.getTime() + HORIZON_MS);

  const tasks = await Task.find({
    dueDate: { $ne: null, $gt: now, $lte: horizon },
    dueSoonSentAt: null,
  }).select('title project assignees dueDate');

  let notified = 0;

  for (const task of tasks) {
    if (!task.assignees.length || !task.dueDate) continue;

    const due = task.dueDate.toISOString();

    await notify(task.assignees, 'due_soon', {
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
export function startDueScheduler(): NodeJS.Timeout {
  const run = (): void => {
    void scanDueSoon()
      .then((count) => {
        if (count > 0) console.log(`[due] notified ${count} task(s) due soon`);
      })
      .catch((error: unknown) => {
        console.error('[due] scan failed', error);
      });
  };

  const timer = setInterval(run, DUE_SCAN_INTERVAL_MS);
  // Never keep the process alive just for the scheduler.
  timer.unref();
  run();

  return timer;
}
