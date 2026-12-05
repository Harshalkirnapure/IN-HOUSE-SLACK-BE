"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const router = (0, express_1.Router)();
/**
 * Reserved for the v2 inbound webhook surface (GitHub, CI, ...). Registered so
 * the URL shape is stable, but every call is explicitly unimplemented.
 */
router.all('*', (_req, res) => {
    res.status(501).json({
        error: 'not_implemented',
        message: 'Inbound webhooks arrive in a later release',
    });
});
exports.default = router;
//# sourceMappingURL=webhooks.js.map