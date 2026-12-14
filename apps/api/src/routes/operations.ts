import { FastifyInstance } from 'fastify';
import { alias } from 'drizzle-orm/pg-core';
import { and, asc, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { applicationSettings, DatabaseInstance, invoices, payments, roles, serviceAccounts, serviceEvents, servicePlans, serviceReconnectionRequests, subscribers, userRoles, users } from '@bcis/database';
import {
  assignReconnectionTechnicianSchema,
  completeReconnectionRequestSchema,
  createReconnectionRequestSchema,
  ERROR_CODES,
  PERMISSIONS,
  reconnectionRequestQuerySchema,
} from '@bcis/shared';
import { canTransitionServiceState } from '@bcis/domain';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

const serviceActionSchema = z.object({
  serviceAccountId: z.string().uuid(),
  reason: z.string().min(3).max(250),
  notes: z.string().max(500).optional(),
});

function subtractCalendarMonths(date: Date, months: number): Date {
  const monthIndex = date.getUTCFullYear() * 12 + date.getUTCMonth() - months;
  const targetYear = Math.floor(monthIndex / 12);
  const targetMonth = ((monthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(date.getUTCDate(), lastDay)));
}

export function registerOperationsRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/operations/suspension-candidates', { preHandler: [requirePermission(PERMISSIONS.SERVICE_SUSPEND)] }, async (_request, reply) => {
    const configuredThreshold = (await db.select({ value: applicationSettings.value })
      .from(applicationSettings)
      .where(eq(applicationSettings.key, 'suspension_threshold_months'))
      .limit(1))[0]?.value;
    const thresholdMonths = Number(configuredThreshold ?? '2');
    if (!Number.isInteger(thresholdMonths) || thresholdMonths < 1 || thresholdMonths > 24) {
      return reply.status(500).send({
        success: false,
        error: { code: ERROR_CODES.INTERNAL_SERVER_ERROR, message: 'Suspension threshold setting must be a whole number from 1 to 24 months.' },
      });
    }

    const cutoff = subtractCalendarMonths(new Date(), thresholdMonths);
    const cutoffDate = cutoff.toISOString().slice(0, 10);
    const candidates = await db.select({
      serviceAccountId: serviceAccounts.id,
      accountNumber: serviceAccounts.accountNumber,
      subscriberNumber: subscribers.accountNumber,
      subscriberName: sql<string>`concat(${subscribers.lastName}, ', ', ${subscribers.firstName})`,
      planName: servicePlans.name,
      oldestUnpaidDueDate: sql<string>`min(${invoices.dueDate}) filter (where ${invoices.dueDate} <= ${cutoffDate})`,
      delinquentInvoiceCount: sql<number>`count(*) filter (where ${invoices.dueDate} <= ${cutoffDate})::int`,
      outstandingCentavos: sql<string>`sum(${invoices.balanceCentavos})::text`,
    }).from(serviceAccounts)
      .innerJoin(subscribers, eq(serviceAccounts.subscriberId, subscribers.id))
      .innerJoin(servicePlans, eq(serviceAccounts.planId, servicePlans.id))
      .innerJoin(invoices, eq(invoices.serviceAccountId, serviceAccounts.id))
      .where(and(eq(serviceAccounts.status, 'ACTIVE'), gt(invoices.balanceCentavos, 0)))
      .groupBy(serviceAccounts.id, subscribers.id, servicePlans.id)
      .having(sql`count(*) filter (where ${invoices.dueDate} <= ${cutoffDate}) > 0`)
      .orderBy(sql`min(${invoices.dueDate}) filter (where ${invoices.dueDate} <= ${cutoffDate}) asc`);

    return reply.send({ success: true, data: candidates, thresholdMonths, cutoffDate });
  });

  app.post('/operations/suspend', { preHandler: [requirePermission(PERMISSIONS.SERVICE_SUSPEND)] }, async (request, reply) => {
    const parsed = serviceActionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid suspend request',
          details: parsed.error.flatten(),
        },
      });
    }

    const actor = request.actor!;
    const target = await db.select().from(serviceAccounts).where(eq(serviceAccounts.id, parsed.data.serviceAccountId)).limit(1);
    const existingAccount = target[0];
    if (!existingAccount) {
      return reply.status(404).send({
        success: false,
        error: {
          code: ERROR_CODES.NOT_FOUND,
          message: 'Service account not found.',
        },
      });
    }

    if (!canTransitionServiceState(existingAccount.status, 'SUSPENDED')) {
      return reply.status(409).send({
        success: false,
        error: {
          code: ERROR_CODES.CONFLICT,
          message: `Service account cannot transition from ${existingAccount.status} to SUSPENDED.`,
        },
      });
    }

    const updated = await db.transaction(async (tx) => {
      const row = await tx
        .update(serviceAccounts)
        .set({
          status: 'SUSPENDED',
          updatedAt: new Date(),
        })
        .where(eq(serviceAccounts.id, parsed.data.serviceAccountId))
        .returning();

      const serviceAccount = row[0];
      if (!serviceAccount) {
        throw new Error('Failed to suspend service account.');
      }

      await tx.insert(serviceEvents).values({
        serviceAccountId: serviceAccount.id,
        eventType: 'SUSPEND',
        fromStatus: existingAccount.status,
        toStatus: 'SUSPENDED',
        reason: parsed.data.reason,
        performedBy: actor.username,
        notes: parsed.data.notes ?? null,
      });

      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'SERVICE_SUSPENDED',
        entity: 'service_accounts',
        entityId: serviceAccount.id,
        reason: parsed.data.reason,
        oldValues: { status: existingAccount.status },
        newValues: { status: 'SUSPENDED' },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return serviceAccount;
    });

    return reply.send({ success: true, data: updated });
  });

  app.get('/operations/reconnection-requests', { preHandler: [requirePermission(PERMISSIONS.SERVICE_RECONNECT)] }, async (request, reply) => {
    const parsed = reconnectionRequestQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid reconnection request query.' } });
    const technician = alias(users, 'assigned_technician');
    const rows = await db.select({
      request: serviceReconnectionRequests,
      accountNumber: serviceAccounts.accountNumber,
      subscriberNumber: subscribers.accountNumber,
      subscriberName: sql<string>`concat(${subscribers.lastName}, ', ', ${subscribers.firstName})`,
      qualifyingReceiptNumber: payments.orNumber,
      technicianName: technician.fullName,
    }).from(serviceReconnectionRequests)
      .innerJoin(serviceAccounts, eq(serviceReconnectionRequests.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(serviceAccounts.subscriberId, subscribers.id))
      .innerJoin(payments, eq(serviceReconnectionRequests.qualifyingPaymentId, payments.id))
      .leftJoin(technician, eq(serviceReconnectionRequests.assignedTechnicianId, technician.id))
      .where(parsed.data.status ? eq(serviceReconnectionRequests.status, parsed.data.status) : undefined)
      .orderBy(desc(serviceReconnectionRequests.requestedAt));
    return reply.send({ success: true, data: rows });
  });

  app.get('/operations/technicians', { preHandler: [requirePermission(PERMISSIONS.SERVICE_RECONNECT)] }, async (_request, reply) => {
    const technicians = await db.select({ id: users.id, username: users.username, fullName: users.fullName })
      .from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(users.isActive, true), eq(roles.code, 'TECHNICIAN')))
      .orderBy(asc(users.fullName));
    return reply.send({ success: true, data: technicians });
  });

  app.post('/operations/reconnection-requests', { preHandler: [requirePermission(PERMISSIONS.SERVICE_RECONNECT)] }, async (request, reply) => {
    const parsed = createReconnectionRequestSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A service account and request reason are required.' } });
    const actor = request.actor!;
    const result = await db.transaction(async (tx) => {
      const account = (await tx.select().from(serviceAccounts)
        .where(eq(serviceAccounts.id, parsed.data.serviceAccountId)).for('update').limit(1))[0];
      if (!account) return { kind: 'missing' as const };
      if (account.status !== 'SUSPENDED' && account.status !== 'DISCONNECTED') return { kind: 'state' as const, status: account.status };
      const balance = (await tx.select({ amount: sql<string>`COALESCE(SUM(${invoices.balanceCentavos}), 0)::text` })
        .from(invoices).where(and(eq(invoices.serviceAccountId, account.id), gt(invoices.balanceCentavos, 0))))[0]?.amount ?? '0';
      if (BigInt(balance) > 0n) return { kind: 'balance' as const, balance };
      const payment = (await tx.select().from(payments).where(and(
        eq(payments.serviceAccountId, account.id), isNull(payments.voidedAt), gt(payments.amountCentavos, 0),
      )).orderBy(desc(payments.paymentDate), desc(payments.postedAt)).limit(1))[0];
      if (!payment) return { kind: 'payment' as const };
      const activeRequest = (await tx.select({ id: serviceReconnectionRequests.id })
        .from(serviceReconnectionRequests)
        .where(and(eq(serviceReconnectionRequests.serviceAccountId, account.id), inArray(serviceReconnectionRequests.status, ['REQUESTED', 'ASSIGNED'])))
        .limit(1))[0];
      if (activeRequest) return { kind: 'duplicate' as const };
      const inserted = (await tx.insert(serviceReconnectionRequests).values({
        serviceAccountId: account.id,
        qualifyingPaymentId: payment.id,
        requestReason: parsed.data.reason,
        requestedBy: actor.id,
      }).returning())[0];
      if (!inserted) throw new Error('Failed to create reconnection request.');
      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'RECONNECTION_REQUESTED',
        entity: 'service_reconnection_requests',
        entityId: inserted.id,
        reason: parsed.data.reason,
        newValues: { serviceAccountId: account.id, qualifyingPaymentId: payment.id, status: 'REQUESTED' },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, request: inserted };
    });
    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Service account not found.' } });
    if (result.kind === 'state') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `A reconnection request requires a suspended or disconnected service (current state: ${result.status}).` } });
    if (result.kind === 'balance') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Outstanding balance ${result.balance} centavos must be paid before reconnection can be requested.` } });
    if (result.kind === 'payment') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'A posted, non-reversed payment is required to qualify for reconnection.' } });
    if (result.kind === 'duplicate') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'An open reconnection request already exists for this service account.' } });
    return reply.status(201).send({ success: true, data: result.request });
  });

  app.post('/operations/reconnection-requests/:id/assign', { preHandler: [requirePermission(PERMISSIONS.SERVICE_RECONNECT)] }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    const parsed = assignReconnectionTechnicianSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A valid request and technician are required.' } });
    const actor = request.actor!;
    if (!actor.roles.includes('SUPER_ADMIN') && !actor.roles.includes('ADMINISTRATOR')) {
      return reply.status(403).send({ success: false, error: { code: ERROR_CODES.FORBIDDEN, message: 'Only an administrator can assign a technician.' } });
    }
    const technician = (await db.select({ id: users.id }).from(users)
      .innerJoin(userRoles, eq(userRoles.userId, users.id))
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(and(eq(users.id, parsed.data.technicianId), eq(users.isActive, true), eq(roles.code, 'TECHNICIAN')))
      .limit(1))[0];
    if (!technician) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Active technician not found.' } });
    const result = await db.transaction(async (tx) => {
      const reconnectionRequest = (await tx.select().from(serviceReconnectionRequests)
        .where(eq(serviceReconnectionRequests.id, params.data.id)).for('update').limit(1))[0];
      if (!reconnectionRequest) return { kind: 'missing' as const };
      if (reconnectionRequest.status !== 'REQUESTED') return { kind: 'state' as const, status: reconnectionRequest.status };
      const updated = (await tx.update(serviceReconnectionRequests).set({
        status: 'ASSIGNED', assignedTechnicianId: technician.id, assignedBy: actor.id, assignedAt: new Date(),
      }).where(eq(serviceReconnectionRequests.id, reconnectionRequest.id)).returning())[0];
      if (!updated) throw new Error('Failed to assign technician.');
      await writeAudit(tx, {
        actorId: actor.id, actorUsername: actor.username, action: 'RECONNECTION_TECHNICIAN_ASSIGNED',
        entity: 'service_reconnection_requests', entityId: updated.id, reason: 'Technician assigned',
        oldValues: { status: reconnectionRequest.status }, newValues: { status: updated.status, technicianId: technician.id },
        ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, request: updated };
    });
    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Reconnection request not found.' } });
    if (result.kind === 'state') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Request is ${result.status}; only REQUESTED items can be assigned.` } });
    return reply.send({ success: true, data: result.request });
  });

  app.post('/operations/reconnection-requests/:id/complete', { preHandler: [requirePermission(PERMISSIONS.SERVICE_RECONNECT)] }, async (request, reply) => {
    const params = z.object({ id: z.string().uuid() }).safeParse(request.params);
    const parsed = completeReconnectionRequestSchema.safeParse(request.body);
    if (!params.success || !parsed.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Completion notes are required.' } });
    const actor = request.actor!;
    const result = await db.transaction(async (tx) => {
      const reconnectionRequest = (await tx.select().from(serviceReconnectionRequests)
        .where(eq(serviceReconnectionRequests.id, params.data.id)).for('update').limit(1))[0];
      if (!reconnectionRequest) return { kind: 'missing' as const };
      if (reconnectionRequest.status !== 'ASSIGNED') return { kind: 'state' as const, status: reconnectionRequest.status };
      const isAdministrator = actor.roles.includes('SUPER_ADMIN') || actor.roles.includes('ADMINISTRATOR');
      if (reconnectionRequest.assignedTechnicianId !== actor.id && !isAdministrator) return { kind: 'owner' as const };
      const account = (await tx.select().from(serviceAccounts)
        .where(eq(serviceAccounts.id, reconnectionRequest.serviceAccountId)).for('update').limit(1))[0];
      if (!account) return { kind: 'account' as const };
      if (account.status !== 'SUSPENDED' && account.status !== 'DISCONNECTED') return { kind: 'service-state' as const, status: account.status };
      const balance = (await tx.select({ amount: sql<string>`COALESCE(SUM(${invoices.balanceCentavos}), 0)::text` })
        .from(invoices).where(and(eq(invoices.serviceAccountId, account.id), gt(invoices.balanceCentavos, 0))))[0]?.amount ?? '0';
      if (BigInt(balance) > 0n) return { kind: 'balance' as const, balance };
      const qualifyingPayment = (await tx.select({ id: payments.id }).from(payments)
        .where(and(eq(payments.id, reconnectionRequest.qualifyingPaymentId), isNull(payments.voidedAt))).limit(1))[0];
      if (!qualifyingPayment) return { kind: 'payment' as const };
      const updatedAccount = (await tx.update(serviceAccounts).set({ status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(serviceAccounts.id, account.id)).returning())[0];
      const updatedRequest = (await tx.update(serviceReconnectionRequests).set({
        status: 'COMPLETED', completionNotes: parsed.data.completionNotes, completedBy: actor.id, completedAt: new Date(),
      }).where(eq(serviceReconnectionRequests.id, reconnectionRequest.id)).returning())[0];
      if (!updatedAccount || !updatedRequest) throw new Error('Failed to complete reconnection.');
      await tx.insert(serviceEvents).values({
        serviceAccountId: account.id, eventType: 'RECONNECT', fromStatus: account.status, toStatus: 'ACTIVE',
        reason: reconnectionRequest.requestReason, performedBy: actor.username, notes: parsed.data.completionNotes,
      });
      await writeAudit(tx, {
        actorId: actor.id, actorUsername: actor.username, action: 'SERVICE_RECONNECTED',
        entity: 'service_reconnection_requests', entityId: updatedRequest.id, reason: parsed.data.completionNotes,
        oldValues: { status: account.status, requestStatus: reconnectionRequest.status },
        newValues: { status: updatedAccount.status, requestStatus: updatedRequest.status, qualifyingPaymentId: qualifyingPayment.id },
        ipAddress: request.ip, userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, request: updatedRequest, serviceAccount: updatedAccount };
    });
    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Reconnection request not found.' } });
    if (result.kind === 'state') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Request is ${result.status}; only ASSIGNED items can be completed.` } });
    if (result.kind === 'owner') return reply.status(403).send({ success: false, error: { code: ERROR_CODES.FORBIDDEN, message: 'Only the assigned technician or an administrator can complete this request.' } });
    if (result.kind === 'account') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Service account not found.' } });
    if (result.kind === 'service-state') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Service is ${result.status}; it cannot be reconnected.` } });
    if (result.kind === 'balance') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: `Outstanding balance ${result.balance} centavos must be paid before completing reconnection.` } });
    if (result.kind === 'payment') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'The qualifying payment was reversed; a new qualifying payment is required.' } });
    return reply.send({ success: true, data: result });
  });

}
