import { createServer } from 'node:http';

import { createApp } from './app';
import { config } from './config';
import { connectDb, disconnectDb } from './db';
import { getIO, initIO } from './realtime/io';
import { startDueScheduler } from './services/dueScheduler';

const app = createApp();
const server = createServer(app);

initIO(server);

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down`);

  getIO().close();
  server.close(() => {
    void disconnectDb().finally(() => process.exit(0));
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

async function main(): Promise<void> {
  await connectDb();

  server.listen(config.PORT, () => {
    console.log(`[server] listening on http://localhost:${config.PORT} (${config.NODE_ENV})`);
  });

  startDueScheduler();
}

void main().catch((error: unknown) => {
  console.error('[server] failed to start', error);
  process.exit(1);
});
