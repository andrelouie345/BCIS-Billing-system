import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  collectionBatchEvents,
  collectionBatchItems,
  collectionAreas,
  collectorAssignments,
  DatabaseInstance,
  numberCounters,
  payments,
  remittances,
  serviceAccounts,
  servicePlans,
  subscribers,
  users,
} from '@bcis/database';
import {
  closeCollectionBatchSchema,
  collectionAssignmentIdSchema,
  createCollectionAreaSchema,
  assignCollectorSchema,
  createCollectionBatchSchema,
  ERROR_CODES,
  PERMISSIONS,
  submitCollectionBatchSchema,
} from '@bcis/shared';
import { calculateRemittanceVariance } from '@bcis/domain';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

const remittanceQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const batchIdSchema = z.object({ id: z.string().uuid() });

export function registerCollectionRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/collections/areas', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_VIEW)] }, async (_request, reply) => {
    const areas = await db.select().from(collectionAreas).where(eq(collectionAreas.isActive, true)).orderBy(asc(collectionAreas.name));
    return reply.send({ success: true, data: areas });
  });

  app.post('/collections/areas', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (request, reply) => {
    const parsed = createCollectionAreaSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid collection area.', details: parsed.error.flatten() } });
    const actor = request.actor!;
    const inserted = await db.insert(collectionAreas).values({ ...parsed.data, description: parsed.data.description ?? null }).onConflictDoNothing().returning();
    const area = inserted[0];
    if (!area) return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'A collection area with that code already exists.' } });
    await writeAudit(db, { actorId: actor.id, actorUsername: actor.username, action: 'COLLECTION_AREA_CREATED', entity: 'collection_areas', entityId: area.id, reason: `Created collection area ${area.code}`, newValues: parsed.data, ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null });
    return reply.status(201).send({ success: true, data: area });
  });

  app.get('/collections/collector-assignments', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (_request, reply) => {
    const rows = await db.select({ id: collectorAssignments.id, userId: users.id, username: users.username, fullName: users.fullName, areaId: collectionAreas.id, areaCode: collectionAreas.code, areaName: collectionAreas.name, isActive: collectorAssignments.isActive, assignedAt: collectorAssignments.assignedAt })
      .from(collectorAssignments).innerJoin(users, eq(collectorAssignments.userId, users.id)).innerJoin(collectionAreas, eq(collectorAssignments.collectionAreaId, collectionAreas.id)).orderBy(asc(collectionAreas.name), asc(users.fullName));
    return reply.send({ success: true, data: rows });
  });

  app.post('/collections/collector-assignments', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (request, reply) => {
    const parsed = assignCollectorSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid collector assignment.', details: parsed.error.flatten() } });
    const [user] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, parsed.data.userId), eq(users.isActive, true))).limit(1);
    const [area] = await db.select({ id: collectionAreas.id }).from(collectionAreas).where(and(eq(collectionAreas.id, parsed.data.collectionAreaId), eq(collectionAreas.isActive, true))).limit(1);
    if (!user || !area) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Active collector or collection area not found.' } });
    const actor = request.actor!;
    const [assignment] = await db.insert(collectorAssignments).values({ ...parsed.data, assignedBy: actor.username, isActive: true })
      .onConflictDoUpdate({ target: [collectorAssignments.userId, collectorAssignments.collectionAreaId], set: { isActive: true, assignedBy: actor.username, assignedAt: new Date() } }).returning();
    if (!assignment) return reply.status(500).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Could not save collector assignment.' } });
    await writeAudit(db, { actorId: actor.id, actorUsername: actor.username, action: 'COLLECTOR_ASSIGNED_TO_AREA', entity: 'collector_assignments', entityId: assignment.id, reason: 'Assigned collector to collection area', newValues: parsed.data, ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null });
    return reply.send({ success: true, data: assignment });
  });

  app.delete('/collections/collector-assignments/:id', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (request, reply) => {
    const parsed = collectionAssignmentIdSchema.safeParse(request.params);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid assignment ID.' } });
    const [assignment] = await db.update(collectorAssignments).set({ isActive: false }).where(eq(collectorAssignments.id, parsed.data.id)).returning();
    if (!assignment) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Collector assignment not found.' } });
    const actor = request.actor!;
    await writeAudit(db, { actorId: actor.id, actorUsername: actor.username, action: 'COLLECTOR_AREA_ASSIGNMENT_REMOVED', entity: 'collector_assignments', entityId: assignment.id, reason: 'Removed collector area assignment', oldValues: { isActive: true }, newValues: { isActive: false }, ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null });
    return reply.send({ success: true, data: assignment });
  });

  app.get('/collections/eligible-collectors', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (_request, reply) => {
    const activeUsers = await db.select({ id: users.id, username: users.username, fullName: users.fullName }).from(users)
      .where(eq(users.isActive, true)).orderBy(asc(users.fullName));
    return reply.send({ success: true, data: activeUsers });
  });

  app.get('/collections/collectors', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (_request, reply) => {
    const collectors = await db.selectDistinct({ id: users.id, username: users.username, fullName: users.fullName })
      .from(users).innerJoin(collectorAssignments, eq(collectorAssignments.userId, users.id))
      .where(and(eq(users.isActive, true), eq(collectorAssignments.isActive, true)))
      .orderBy(asc(users.fullName));
    return reply.send({ success: true, data: collectors });
  });

  app.get('/collections/batches', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_VIEW)] }, async (request, reply) => {
    const query = remittanceQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const rows = await db
      .select({
        batch: remittances,
        collectorName: users.fullName,
        collectorUsername: users.username,
      })
      .from(remittances)
      .leftJoin(users, eq(remittances.collectorId, users.id))
      .orderBy(desc(remittances.collectionDate))
      .limit(query.limit)
      .offset(offset);

    return reply.send({
      success: true,
      data: rows,
      pagination: {
        page: query.page,
        limit: query.limit,
      },
    });
  });

  app.post('/collections/batches', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, async (request, reply) => {
    const parsed = createCollectionBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid collection batch payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const payload = parsed.data;
    const actor = request.actor!;
    const collector = (await db.select({ id: users.id }).from(users).where(and(
      eq(users.id, payload.collectorId),
      eq(users.isActive, true),
    )).limit(1))[0];
    if (!collector) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Active collector not found.' } });
    const assignments = await db.select({ collectionAreaId: collectorAssignments.collectionAreaId }).from(collectorAssignments)
      .where(and(eq(collectorAssignments.userId, payload.collectorId), eq(collectorAssignments.isActive, true)));
    const areaIds = new Set(assignments.map((assignment) => assignment.collectionAreaId));
    if (areaIds.size === 0) return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Assign this collector to an active collection area before creating a route.' } });
    const year = Number(payload.collectionDate.slice(0, 4));
    const counterSeries = `batch-${year}`;

    const batch = await db.transaction(async (tx) => {
      await tx.insert(numberCounters).values({
        seriesName: counterSeries,
        prefix: `BATCH-${year}-`,
        currentValue: 0n,
        padding: 4,
        description: `Collection batch sequence for ${year}`,
      }).onConflictDoNothing();
      const counter = (await tx
        .select()
        .from(numberCounters)
        .where(eq(numberCounters.seriesName, counterSeries))
        .for('update')
        .limit(1))[0];
      if (!counter) throw new Error(`Collection batch counter '${counterSeries}' could not be allocated.`);

      const nextCounterValue = counter.currentValue + 1n;
      const remittanceNumber = `${counter.prefix}${nextCounterValue.toString().padStart(counter.padding, '0')}`;
      await tx.update(numberCounters)
        .set({ currentValue: nextCounterValue, updatedAt: new Date() })
        .where(eq(numberCounters.seriesName, counterSeries));

      if (payload.serviceAccountIds.length) {
        const accounts = await tx.select({ id: serviceAccounts.id, collectionAreaId: serviceAccounts.collectionAreaId })
          .from(serviceAccounts)
          .where(inArray(serviceAccounts.id, payload.serviceAccountIds));
        if (accounts.length !== payload.serviceAccountIds.length) {
          throw new Error('One or more assigned service accounts do not exist.');
        }
        if (accounts.some((account) => !account.collectionAreaId || !areaIds.has(account.collectionAreaId))) {
          throw new Error('Every route account must belong to an area assigned to this collector.');
        }
      }

      const inserted = await tx
        .insert(remittances)
        .values({
          remittanceNumber,
          collectorId: payload.collectorId,
          collectionDate: payload.collectionDate,
          expectedCentavos: payload.expectedCentavos,
          actualCentavos: null,
          shortCentavos: 0,
          overCentavos: 0,
          status: 'OPEN',
          notes: payload.notes ?? null,
        })
        .returning();

      const row = inserted[0];
      if (!row) {
        throw new Error('Failed to create collection batch.');
      }

      if (payload.serviceAccountIds.length) {
        await tx.insert(collectionBatchItems).values(payload.serviceAccountIds.map((serviceAccountId, index) => ({
          batchId: row.id,
          serviceAccountId,
          routePosition: index + 1,
        })));
      }
      await tx.insert(collectionBatchEvents).values({
        batchId: row.id,
        fromStatus: null,
        toStatus: 'OPEN',
        performedBy: actor.username,
      });

      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'COLLECTION_BATCH_CREATED',
        entity: 'remittances',
        entityId: row.id,
        reason: `Created remittance ${remittanceNumber}`,
        newValues: {
          expectedCentavos: payload.expectedCentavos,
          assignedServiceAccounts: payload.serviceAccountIds.length,
          status: 'OPEN',
        },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return row;
    });

    return reply.status(201).send({ success: true, data: batch });
  });

  app.get('/collections/batches/:id/route', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_VIEW)] }, async (request, reply) => {
    const params = batchIdSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid batch ID.' } });
    const batch = (await db.select().from(remittances).where(eq(remittances.id, params.data.id)).limit(1))[0];
    if (!batch) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Collection batch not found.' } });
    const route = await db.select({
      routePosition: collectionBatchItems.routePosition,
      serviceAccountId: serviceAccounts.id,
      serviceAccountNumber: serviceAccounts.accountNumber,
      status: serviceAccounts.status,
      planName: servicePlans.name,
      subscriberNumber: subscribers.accountNumber,
      subscriberFirstName: subscribers.firstName,
      subscriberLastName: subscribers.lastName,
      phone: subscribers.primaryPhone,
      invoiceNumber: sql<string | null>`(
        SELECT invoice_number FROM invoices
        WHERE service_account_id = ${serviceAccounts.id} AND balance_centavos > 0
        ORDER BY due_date, posted_at, id LIMIT 1
      )`,
      balanceCentavos: sql<string>`COALESCE((
        SELECT SUM(balance_centavos)::text FROM invoices
        WHERE service_account_id = ${serviceAccounts.id} AND balance_centavos > 0
      ), '0')`,
    }).from(collectionBatchItems)
      .innerJoin(serviceAccounts, eq(collectionBatchItems.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(serviceAccounts.subscriberId, subscribers.id))
      .innerJoin(servicePlans, eq(serviceAccounts.planId, servicePlans.id))
      .where(eq(collectionBatchItems.batchId, batch.id))
      .orderBy(asc(collectionBatchItems.routePosition));
    const collected = await db.select({ totalCentavos: sql<string>`COALESCE(SUM(${payments.amountCentavos})::text, '0')` })
      .from(payments).where(and(eq(payments.remittanceId, batch.id), isNull(payments.voidedAt)));
    return reply.send({ success: true, data: { batch, route, collectedCentavos: collected[0]?.totalCentavos ?? '0' } });
  });

  const transitionBatch = async (
    request: FastifyRequest,
    reply: FastifyReply,
    expectedStatus: string,
    nextStatus: string,
    extras: { actualCentavos?: number; reason?: string } = {},
  ) => {
    const params = batchIdSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid batch ID.' } });
    const actor = request.actor!;
    const result = await db.transaction(async (tx) => {
      const batch = (await tx.select().from(remittances).where(eq(remittances.id, params.data.id)).for('update').limit(1))[0];
      if (!batch) return { kind: 'missing' as const };
      if (batch.status !== expectedStatus) return { kind: 'state' as const, status: batch.status };
      const hasVariance = (batch.shortCentavos ?? 0) !== 0 || (batch.overCentavos ?? 0) !== 0;
      if (nextStatus === 'CLOSED' && hasVariance && !extras.reason) {
        return { kind: 'closure-reason' as const };
      }
      const actual = extras.actualCentavos ?? batch.actualCentavos;
      const variance = actual === null ? null : calculateRemittanceVariance(BigInt(batch.expectedCentavos), BigInt(actual));
      const now = new Date();
      const updated = (await tx.update(remittances).set({
        status: nextStatus as typeof batch.status,
        ...(nextStatus === 'IN_PROGRESS' ? { dispatchedAt: now } : {}),
        ...(nextStatus === 'SUBMITTED' ? {
          actualCentavos: actual,
          shortCentavos: variance && variance.differenceCentavos < 0n ? Number(-variance.differenceCentavos) : 0,
          overCentavos: variance && variance.differenceCentavos > 0n ? Number(variance.differenceCentavos) : 0,
          submittedAt: now,
        } : {}),
        ...(nextStatus === 'RECONCILED' ? { reconciledAt: now, verifiedAt: now, verifiedBy: actor.username } : {}),
        ...(nextStatus === 'CLOSED' ? { closedAt: now, closedBy: actor.username } : {}),
        ...(extras.reason && nextStatus === 'CLOSED' ? { notes: `${batch.notes ? `${batch.notes}\n` : ''}Closure: ${extras.reason}` } : {}),
      }).where(eq(remittances.id, batch.id)).returning())[0];
      if (!updated) throw new Error('Failed to update collection batch.');
      await tx.insert(collectionBatchEvents).values({
        batchId: batch.id,
        fromStatus: expectedStatus,
        toStatus: nextStatus,
        reason: extras.reason ?? null,
        performedBy: actor.username,
      });
      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: `COLLECTION_BATCH_${nextStatus}`,
        entity: 'remittances',
        entityId: batch.id,
        reason: extras.reason ?? `Transitioned ${expectedStatus} to ${nextStatus}`,
        oldValues: { status: expectedStatus },
        newValues: { status: nextStatus, actualCentavos: actual },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, batch: updated };
    });
    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Collection batch not found.' } });
    if (result.kind === 'state') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Batch is ${result.status}; expected ${expectedStatus}.` } });
    if (result.kind === 'closure-reason') return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A reason is required to close a batch with a shortage or overage.' } });
    return reply.send({ success: true, data: result.batch });
  };

  app.post('/collections/batches/:id/dispatch', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_MANAGE)] }, (request, reply) =>
    transitionBatch(request, reply, 'OPEN', 'IN_PROGRESS'));

  app.post('/collections/batches/:id/submit', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_RECONCILE)] }, async (request, reply) => {
    const parsed = submitCollectionBatchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A valid actual amount is required.' } });
    return transitionBatch(request, reply, 'IN_PROGRESS', 'SUBMITTED', { actualCentavos: parsed.data.actualCentavos });
  });

  app.post('/collections/batches/:id/remit', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_RECONCILE)] }, (request, reply) =>
    transitionBatch(request, reply, 'SUBMITTED', 'REMITTED'));

  app.post('/collections/batches/:id/reconcile', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_RECONCILE)] }, (request, reply) =>
    transitionBatch(request, reply, 'REMITTED', 'RECONCILED'));

  app.post('/collections/batches/:id/close', { preHandler: [requirePermission(PERMISSIONS.COLLECTION_CLOSE)] }, async (request, reply) => {
    const parsed = closeCollectionBatchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid closure reason.' } });
    return transitionBatch(request, reply, 'RECONCILED', 'CLOSED', { reason: parsed.data.reason });
  });
}
