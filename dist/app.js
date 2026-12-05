"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createApp = createApp;
const cookie_parser_1 = __importDefault(require("cookie-parser"));
const cors_1 = __importDefault(require("cors"));
const express_1 = __importDefault(require("express"));
const helmet_1 = __importDefault(require("helmet"));
const mongoose_1 = __importDefault(require("mongoose"));
const morgan_1 = __importDefault(require("morgan"));
const config_1 = require("./config");
const error_1 = require("./middleware/error");
const activity_1 = __importDefault(require("./routes/activity"));
const analytics_1 = __importDefault(require("./routes/analytics"));
const auth_1 = __importDefault(require("./routes/auth"));
const columns_1 = __importDefault(require("./routes/columns"));
const comments_1 = __importDefault(require("./routes/comments"));
const notifications_1 = __importDefault(require("./routes/notifications"));
const projects_1 = __importDefault(require("./routes/projects"));
const tasks_1 = __importDefault(require("./routes/tasks"));
const users_1 = __importDefault(require("./routes/users"));
const webhooks_1 = __importDefault(require("./routes/webhooks"));
/** mongoose readyState, including 99 (uninitialised), as readable names. */
const DB_STATES = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
    99: 'uninitialized',
};
/**
 * Builds the Express app. `index.ts` owns the HTTP server, Socket.IO and the
 * database connection; tests mount this on an ephemeral port instead.
 */
function createApp() {
    const app = (0, express_1.default)();
    app.use((0, helmet_1.default)());
    app.use((0, cors_1.default)({
        origin: config_1.config.CLIENT_URL,
        credentials: true,
    }));
    if (config_1.config.NODE_ENV !== 'test') {
        app.use((0, morgan_1.default)(config_1.config.NODE_ENV === 'production' ? 'combined' : 'dev'));
    }
    app.use(express_1.default.json({ limit: '1mb' }));
    app.use((0, cookie_parser_1.default)());
    // Readiness, not just liveness: a probe must not report healthy while the
    // database every route depends on is unreachable.
    app.get('/api/health', (_req, res) => {
        const state = DB_STATES[mongoose_1.default.connection.readyState] ?? 'unknown';
        const ok = mongoose_1.default.connection.readyState === 1;
        res.status(ok ? 200 : 503).json({ ok, db: state });
    });
    app.use('/api/auth', auth_1.default);
    app.use('/api/users', users_1.default);
    app.use('/api/projects', projects_1.default);
    app.use('/api/columns', columns_1.default);
    app.use('/api/tasks', tasks_1.default);
    app.use('/api/tasks', comments_1.default);
    app.use('/api/notifications', notifications_1.default);
    app.use('/api/projects', activity_1.default);
    app.use('/api/projects', analytics_1.default);
    app.use('/api/webhooks', webhooks_1.default);
    app.use(error_1.notFoundHandler);
    app.use(error_1.errorHandler);
    return app;
}
//# sourceMappingURL=app.js.map