import { FastifyInstance } from 'fastify';
import { sql } from 'drizzle-orm';
import { DatabaseInstance } from '@bcis/database';
import { HealthResponse } from '@bcis/shared';

export function registerHealthRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/health', async (_req, reply) => {
    const start = Date.now();
    let dbConnected = false;
    let dbLatencyMs: number | undefined = undefined;
    let dbError: string | undefined = undefined;

    try {
      await db.execute(sql`SELECT 1`);
      dbConnected = true;
      dbLatencyMs = Date.now() - start;
    } catch (err: unknown) {
      dbConnected = false;
      dbError = err instanceof Error ? err.message : 'Database query failed';
    }

    const status: HealthResponse['status'] = dbConnected ? 'ok' : 'degraded';
    const response: HealthResponse = {
      status,
      timestamp: new Date().toISOString(),
      version: '1.0.0',
      database: {
        connected: dbConnected,
        latencyMs: dbLatencyMs,
        error: dbError,
      },
    };

    const statusCode = dbConnected ? 200 : 503;
    return reply.status(statusCode).send(response);
  });
}
