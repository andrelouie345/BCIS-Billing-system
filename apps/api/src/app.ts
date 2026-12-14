import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import { env } from './config/env.js';
import { createDbClient } from '@bcis/database';
import { setupErrorHandler } from './plugins/error-handler.js';
import { setupAuthPlugin } from './plugins/auth.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerPlanRoutes } from './routes/plans.js';
import { registerSubscriberRoutes } from './routes/subscribers.js';
import { registerBillingRoutes } from './routes/billing.js';
import { registerOperationsRoutes } from './routes/operations.js';
import { registerPaymentRoutes } from './routes/payments.js';
import { registerCollectionRoutes } from './routes/collections.js';
import { registerReportRoutes } from './routes/reports.js';

export function buildApp(): {
  app: FastifyInstance;
  db: ReturnType<typeof createDbClient>['db'];
  client: ReturnType<typeof createDbClient>['client'];
} {
  const app = Fastify({
    logger: {
      level: env.NODE_ENV === 'test' ? 'silent' : 'info',
      transport:
        env.NODE_ENV === 'development'
          ? {
              target: 'pino-pretty',
              options: {
                translateTime: 'HH:MM:ss Z',
                ignore: 'pid,hostname',
              },
            }
          : undefined,
    },
  });

  // Security Headers
  app.register(helmet, {
    contentSecurityPolicy: false, // Managed by Electron client CSP
  });

  app.register(multipart, {
    limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 3 },
  });

  // CORS configured for LAN and Electron clients
  const allowedOrigins = env.ALLOWED_ORIGINS.split(',').map((o) => o.trim());
  app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        return cb(null, true);
      }
      return cb(new Error('Not allowed by CORS'), false);
    },
    credentials: true,
  });

  // Global Error Handler
  setupErrorHandler(app);

  // Initialize DB Connection
  const { db, client } = createDbClient(env.DATABASE_URL);

  // Setup Auth & Actor Context Plugin
  setupAuthPlugin(app, db);

  // Register Routes
  registerHealthRoutes(app, db);
  registerAuthRoutes(app, db);
  registerAdminRoutes(app, db);
  registerPlanRoutes(app, db);
  registerSubscriberRoutes(app, db);
  registerBillingRoutes(app, db);
  registerOperationsRoutes(app, db);
  registerPaymentRoutes(app, db);
  registerCollectionRoutes(app, db);
  registerReportRoutes(app, db);

  return { app, db, client };
}
