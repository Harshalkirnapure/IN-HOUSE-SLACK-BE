import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import morgan from 'morgan';

import { config } from './config';
import { errorHandler, notFoundHandler } from './middleware/error';
import activityRoutes from './routes/activity';
import analyticsRoutes from './routes/analytics';
import authRoutes from './routes/auth';
import columnRoutes from './routes/columns';
import commentRoutes from './routes/comments';
import notificationRoutes from './routes/notifications';
import projectRoutes from './routes/projects';
import taskRoutes from './routes/tasks';
import userRoutes from './routes/users';
import webhookRoutes from './routes/webhooks';

/** mongoose readyState, including 99 (uninitialised), as readable names. */
const DB_STATES: Record<number, string> = {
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
export function createApp(): Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: config.CLIENT_URL,
      credentials: true,
    }),
  );
  if (config.NODE_ENV !== 'test') {
    app.use(morgan(config.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // Readiness, not just liveness: a probe must not report healthy while the
  // database every route depends on is unreachable.
  app.get('/api/health', (_req, res) => {
    const state = DB_STATES[mongoose.connection.readyState] ?? 'unknown';
    const ok = mongoose.connection.readyState === 1;

    res.status(ok ? 200 : 503).json({ ok, db: state });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/columns', columnRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/tasks', commentRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/projects', activityRoutes);
  app.use('/api/projects', analyticsRoutes);
  app.use('/api/webhooks', webhookRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
