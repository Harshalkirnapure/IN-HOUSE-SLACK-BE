"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const shared_1 = require("@teamflow/shared");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const validate_1 = require("../middleware/validate");
const Activity_1 = require("../models/Activity");
const router = (0, express_1.Router)();
router.use(auth_1.requireAuth);
/** Project activity feed, newest first. */
router.get('/:id/activity', validate_1.validateIdParam, (0, validate_1.validate)(shared_1.listQuerySchema, 'query'), (0, error_1.asyncHandler)(async (req, res) => {
    const userId = (0, auth_1.requireUserId)(req);
    await (0, auth_1.assertProjectMember)(userId, req.params.id);
    const { limit } = req.query;
    const activity = await Activity_1.Activity.find({ project: req.params.id })
        .sort({ createdAt: -1 })
        .limit(limit)
        .populate('actor', 'name email avatarUrl');
    res.json(activity);
}));
exports.default = router;
//# sourceMappingURL=activity.js.map