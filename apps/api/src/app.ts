import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { env } from './config/env.js';
import { createDbClient } from '@bcis/database';
import { setupErrorHandler } from './plugins/error-handler.js';
import { setupAuthPlugin } from './plugins/auth.js';
import { registerHealthRoutes } from './routes/health.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAdminRoutes } from './routes/admin.js';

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

  return { app, db, client };
}
