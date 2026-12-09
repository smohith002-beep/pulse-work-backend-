import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import taskRoutes from './routes/tasks.js';
import aiRoutes from './routes/ai.js';
import notificationRoutes from './routes/notifications.js';
import chatRoutes from './routes/chat.js';
import { notFound, errorHandler } from './middleware/errors.js';
import { logger } from './utils/logger.js';

export function createApp() {
  const app = express();
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({
    origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    credentials: true
  }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.on('finish', () => {
      if (res.statusCode >= 400 && res.statusCode < 500) {
        logger.warn('API request rejected', {
          status: res.statusCode,
          endpoint: req.originalUrl,
          method: req.method,
          user: req.user ? req.user.id : undefined
        });
      }
    });
    next();
  });
  app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false }));

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/tasks', taskRoutes);
  app.use('/api/ai/tasks', aiRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/chat', chatRoutes);
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
