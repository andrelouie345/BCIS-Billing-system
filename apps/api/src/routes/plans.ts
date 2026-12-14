import { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { DatabaseInstance, servicePlans } from '@bcis/database';
import { createPlanSchema, ERROR_CODES, PERMISSIONS } from '@bcis/shared';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

export function registerPlanRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/plans', { preHandler: [requirePermission(PERMISSIONS.PLAN_VIEW)] }, async (_request, reply) => {
    const rows = await db.select().from(servicePlans).orderBy(servicePlans.name);

    return reply.send({
      success: true,
      data: rows,
    });
  });

  app.post('/plans', { preHandler: [requirePermission(PERMISSIONS.PLAN_MANAGE)] }, async (request, reply) => {
    const parseResult = createPlanSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid plan payload',
          details: parseResult.error.flatten(),
        },
      });
    }

    const payload = parseResult.data;
    const existingPlan = await db.select().from(servicePlans).where(eq(servicePlans.code, payload.code)).limit(1);
    if (existingPlan[0]) {
      return reply.status(409).send({
        success: false,
        error: {
          code: ERROR_CODES.CONFLICT,
          message: `Plan code '${payload.code}' already exists.`,
        },
      });
    }

    const actor = request.actor!;
    const inserted = await db.transaction(async (tx) => {
      const row = await tx
        .insert(servicePlans)
        .values({
          code: payload.code,
          name: payload.name,
          serviceType: payload.serviceType,
          monthlyRateCentavos: payload.monthlyRateCentavos,
          installationFeeCentavos: payload.installationFeeCentavos,
          description: payload.description ?? null,
          isActive: payload.isActive,
          speedMbps: payload.speedMbps ?? null,
          channelCount: payload.channelCount ?? null,
        })
        .returning();

      const insertedPlan = row[0];
      if (!insertedPlan) {
        throw new Error('Failed to create plan row.');
      }

      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'PLAN_CREATED',
        entity: 'service_plans',
        entityId: insertedPlan.id,
        reason: `Created plan ${payload.code}`,
        newValues: payload,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return insertedPlan;
    });

    return reply.status(201).send({
      success: true,
      data: inserted,
    });
  });
}
