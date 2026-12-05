"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.notify = notify;
exports.logActivity = logActivity;
const Activity_1 = require("../models/Activity");
const Notification_1 = require("../models/Notification");
const io_1 = require("../realtime/io");
/**
 * Stores one notification per recipient and pushes it to each user room, so a
 * user with several tabs sees the same ping everywhere.
 */
async function notify(userIds, type, payload) {
    const unique = [...new Set(userIds.map(String))];
    if (unique.length === 0)
        return;
    const docs = await Notification_1.Notification.insertMany(unique.map((user) => ({ user, type, payload, read: false })));
    const io = (0, io_1.getIO)();
    for (const notification of docs) {
        io.to(`user:${String(notification.user)}`).emit('notification:new', { notification });
    }
}
/** Appends to the project activity log and fans it out to the project room. */
async function logActivity({ project, actor, verb, target, meta = {}, }) {
    const activity = await Activity_1.Activity.create({
        project,
        actor,
        verb,
        target,
        meta,
    });
    await activity.populate('actor', 'name email avatarUrl');
    (0, io_1.getIO)()
        .to(`project:${String(project)}`)
        .emit('activity:new', { activity });
}
//# sourceMappingURL=notify.js.map