"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_http_1 = require("node:http");
const app_1 = require("./app");
const config_1 = require("./config");
const db_1 = require("./db");
const io_1 = require("./realtime/io");
const dueScheduler_1 = require("./services/dueScheduler");
const app = (0, app_1.createApp)();
const server = (0, node_http_1.createServer)(app);
(0, io_1.initIO)(server);
let shuttingDown = false;
function shutdown(signal) {
    if (shuttingDown)
        return;
    shuttingDown = true;
    console.log(`[server] ${signal} received, shutting down`);
    (0, io_1.getIO)().close();
    server.close(() => {
        void (0, db_1.disconnectDb)().finally(() => process.exit(0));
    });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
async function main() {
    await (0, db_1.connectDb)();
    server.listen(config_1.config.PORT, () => {
        console.log(`[server] listening on http://localhost:${config_1.config.PORT} (${config_1.config.NODE_ENV})`);
    });
    (0, dueScheduler_1.startDueScheduler)();
}
void main().catch((error) => {
    console.error('[server] failed to start', error);
    process.exit(1);
});
//# sourceMappingURL=index.js.map