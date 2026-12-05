"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Notification_1 = require("../models/Notification");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
/** Newest first; `?unread=true` narrows to unread only. */
router.get('/', (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const unreadOnly = req.query.unread === 'true';
    const notifications = await Notification_1.Notification.find({
        user: userId,
        ...(unreadOnly ? { read: false } : {}),
    })
        .sort({ createdAt: -1 })
        .limit(50);
    res.json(notifications);
}));
router.get('/unread-count', (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const count = await Notification_1.Notification.countDocuments({ user: userId, read: false });
    res.json({ count });
}));
router.post('/read-all', (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    await Notification_1.Notification.updateMany({ user: userId, read: false }, { $set: { read: true } });
    res.status(204).end();
}));
router.post('/:id/read', validate_1.validateIdParam, (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    const notification = await Notification_1.Notification.findOneAndUpdate({ _id: req.params.id, user: userId }, { $set: { read: true } }, { new: true });
    if (!notification) {
        res.status(404).json({ error: 'not_found', message: 'Notification not found' });
        return;
    }
    res.json(notification);
}));
exports.default = router;
//# sourceMappingURL=notifications.js.map