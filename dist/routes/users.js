"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const auth_1 = require("../middleware/auth");
const error_1 = require("../middleware/error");
const User_1 = require("../models/User");
const router = (0, express_1.Router)();
router.get('/me', auth_1.requireAuth, (0, error_1.asyncHandler)(async (req, res) => {
    const user = await User_1.User.findById(req.userId);
    if (!user) {
        throw new error_1.HttpError(401, 'unauthorized', 'Account no longer exists');
    }
    res.json({ user });
}));
exports.default = router;
//# sourceMappingURL=users.js.map