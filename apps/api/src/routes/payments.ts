import { FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  advanceBalance,
  collectionBatchItems,
  DatabaseInstance,
  gcashProofs,
  invoices,
  numberCounters,
  paymentAllocations,
  paymentReversals,
  payments,
  remittances,
  serviceAccounts,
  subscribers,
} from '@bcis/database';
import { allocatePaymentManually, allocatePaymentOldestFirst, ManualAllocationError } from '@bcis/domain';
import {
  createGcashProofSchema,
  createPaymentSchema,
  ERROR_CODES,
  PERMISSIONS,
  rejectGcashProofSchema,
  reversePaymentSchema,
  type CreatePaymentInput,
} from '@bcis/shared';
import { requirePermission } from '../plugins/auth.js';
import type { RequestActor } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

const paymentQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
const proofQuerySchema = z.object({
  status: z.enum(['PENDING_VERIFICATION', 'VERIFIED', 'REJECTED']).optional(),
});
const idParamSchema = z.object({ id: z.string().uuid() });
const proofDirectory = join(process.cwd(), 'uploads', 'payment-proofs');

function evidenceExtension(contentType: string, buffer: Buffer): string | null {
  if (contentType === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (contentType === 'image/jpeg' && buffer.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) return 'jpg';
  if (contentType === 'application/pdf' && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  return null;
}

type PaymentTransaction = Parameters<Parameters<DatabaseInstance['transaction']>[0]>[0];

export async function postPaymentInTransaction(
  tx: PaymentTransaction,
  payload: CreatePaymentInput,
  actor: Pick<RequestActor, 'id' | 'username'>,
  requestInfo: { ip: string; userAgent: string | null },
) {
  const account = (await tx
    .select()
    .from(serviceAccounts)
    .where(eq(serviceAccounts.id, payload.serviceAccountId))
    .for('update')
    .limit(1))[0];
  if (!account) throw new Error('Service account not found.');

  if (payload.remittanceId) {
    const batch = (await tx.select().from(remittances)
      .where(eq(remittances.id, payload.remittanceId)).for('update').limit(1))[0];
    if (!batch || batch.status !== 'IN_PROGRESS') throw new Error('Payments can only be attached to an IN_PROGRESS collection batch.');
    if (batch.collectorId !== actor.id) throw new Error('Only the assigned collector can record payments for this batch.');
    const assignment = (await tx.select({ serviceAccountId: collectionBatchItems.serviceAccountId })
      .from(collectionBatchItems)
      .where(and(
        eq(collectionBatchItems.batchId, batch.id),
        eq(collectionBatchItems.serviceAccountId, account.id),
      )).limit(1))[0];
    if (!assignment) throw new Error('Service account is not assigned to this collection route.');
  }

  if (payload.paymentMethod === 'GCASH' && payload.referenceNumber) {
    const duplicate = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(
        eq(payments.paymentMethod, 'GCASH'),
        sql`LOWER(${payments.referenceNumber}) = LOWER(${payload.referenceNumber.trim()})`,
        isNull(payments.voidedAt),
      ))
      .limit(1);
    if (duplicate[0]) throw new Error('Duplicate verified GCash reference is blocked.');
  }

  const openInvoices = await tx
    .select({
      id: invoices.id,
      invoiceNumber: invoices.invoiceNumber,
      dueDate: invoices.dueDate,
      invoiceDate: invoices.postedAt,
      totalAmountCentavos: invoices.totalAmountCentavos,
      paidAmountCentavos: invoices.paidAmountCentavos,
      remainingBalanceCentavos: invoices.balanceCentavos,
    })
    .from(invoices)
    .where(and(eq(invoices.serviceAccountId, payload.serviceAccountId), sql`${invoices.balanceCentavos} > 0`))
    .orderBy(invoices.dueDate, invoices.postedAt, invoices.id)
    .for('update');
  const allocationInputs = openInvoices.map((invoice) => ({
    ...invoice,
    invoiceDate: invoice.invoiceDate ?? invoice.dueDate,
    totalAmountCentavos: BigInt(invoice.totalAmountCentavos),
    paidAmountCentavos: BigInt(invoice.paidAmountCentavos),
    remainingBalanceCentavos: BigInt(invoice.remainingBalanceCentavos),
  }));
  const allocationPlan = payload.manualAllocations
    ? allocatePaymentManually(
        BigInt(payload.amountCentavos),
        allocationInputs,
        payload.manualAllocations.map((allocation) => ({
          invoiceId: allocation.invoiceId,
          allocatedCentavos: BigInt(allocation.allocatedCentavos),
        })),
      )
    : allocatePaymentOldestFirst(BigInt(payload.amountCentavos), allocationInputs);

  await tx.insert(numberCounters).values({
    seriesName: 'receipt', prefix: 'RCPT-', currentValue: 0n, padding: 6,
    description: 'Official collection receipt counter',
  }).onConflictDoNothing();
  const counter = (await tx.select().from(numberCounters)
    .where(eq(numberCounters.seriesName, 'receipt')).for('update').limit(1))[0];
  if (!counter) throw new Error('Receipt number counter could not be allocated.');
  const nextReceiptValue = counter.currentValue + 1n;
  const receiptNumber = `${counter.prefix}${nextReceiptValue.toString().padStart(counter.padding, '0')}`;
  await tx.update(numberCounters).set({ currentValue: nextReceiptValue, updatedAt: new Date() })
    .where(eq(numberCounters.seriesName, 'receipt'));

  const unappliedCredit = allocationPlan.unappliedCreditCentavos;
  if (unappliedCredit > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Unapplied credit exceeds the supported range.');
  const paymentRows = await tx.insert(payments).values({
    orNumber: receiptNumber,
    serviceAccountId: account.id,
    subscriberId: account.subscriberId,
    paymentMethod: payload.paymentMethod,
    amountCentavos: payload.amountCentavos,
    advanceCentavos: Number(unappliedCredit),
    referenceNumber: payload.referenceNumber?.trim() || null,
    paymentDate: payload.paymentDate ?? new Date().toISOString().slice(0, 10),
    receivedBy: actor.username,
    collectionAreaId: payload.collectionAreaId ?? null,
    remittanceId: payload.remittanceId ?? null,
    notes: payload.notes ?? null,
  }).returning();
  const payment = paymentRows[0];
  if (!payment) throw new Error('Failed to create payment record.');

  for (const allocation of allocationPlan.allocations) {
    await tx.insert(paymentAllocations).values({
      paymentId: payment.id,
      invoiceId: allocation.invoiceId,
      allocatedCentavos: Number(allocation.allocatedCentavos),
    });
    const invoice = (await tx.select().from(invoices).where(eq(invoices.id, allocation.invoiceId)).limit(1))[0];
    if (!invoice) throw new Error(`Invoice ${allocation.invoiceId} no longer exists.`);
    const balance = BigInt(invoice.balanceCentavos) - allocation.allocatedCentavos;
    const paid = BigInt(invoice.paidAmountCentavos) + allocation.allocatedCentavos;
    if (balance < 0n || paid > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`Invalid allocation for ${invoice.invoiceNumber}.`);
    await tx.update(invoices).set({
      paidAmountCentavos: Number(paid),
      balanceCentavos: Number(balance),
      status: balance > 0n ? 'PARTIAL' : 'PAID',
    }).where(eq(invoices.id, invoice.id));
  }

  if (unappliedCredit > 0n) {
    const balanceRow = (await tx.select().from(advanceBalance)
      .where(eq(advanceBalance.serviceAccountId, account.id)).for('update').limit(1))[0];
    const nextBalance = BigInt(balanceRow?.balanceCentavos ?? 0) + unappliedCredit;
    if (nextBalance > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Subscriber credit exceeds the supported range.');
    if (balanceRow) {
      await tx.update(advanceBalance).set({ balanceCentavos: Number(nextBalance), updatedAt: new Date() })
        .where(eq(advanceBalance.serviceAccountId, account.id));
    } else {
      await tx.insert(advanceBalance).values({ serviceAccountId: account.id, balanceCentavos: Number(nextBalance) });
    }
  }

  await writeAudit(tx, {
    actorId: actor.id,
    actorUsername: actor.username,
    action: 'PAYMENT_POSTED',
    entity: 'payments',
    entityId: payment.id,
    reason: `Posted payment ${receiptNumber}`,
    newValues: {
      amountCentavos: payload.amountCentavos,
      paymentMethod: payload.paymentMethod,
      allocations: allocationPlan.allocations.map((item) => ({ invoiceId: item.invoiceId, allocatedCentavos: item.allocatedCentavos.toString() })),
    },
    ipAddress: requestInfo.ip,
    userAgent: requestInfo.userAgent,
  });
  return payment;
}

export function registerPaymentRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/payments', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_VIEW)] }, async (request, reply) => {
    const query = paymentQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const rows = await db
      .select()
      .from(payments)
      .orderBy(desc(payments.postedAt))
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

  app.get('/payments/gcash/proofs', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_VERIFY)] }, async (request, reply) => {
    const parsedQuery = proofQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.status(400).send({
        success: false,
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid proof status filter.' },
      });
    }
    const rows = await db
      .select({
        proof: gcashProofs,
        serviceAccountNumber: serviceAccounts.accountNumber,
        subscriberNumber: subscribers.accountNumber,
        subscriberFirstName: subscribers.firstName,
        subscriberLastName: subscribers.lastName,
      })
      .from(gcashProofs)
      .innerJoin(serviceAccounts, eq(gcashProofs.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(serviceAccounts.subscriberId, subscribers.id))
      .where(parsedQuery.data.status ? eq(gcashProofs.status, parsedQuery.data.status) : undefined)
      .orderBy(desc(gcashProofs.submittedAt))
      .limit(100);
    return reply.send({
      success: true,
      data: rows.map(({ proof, ...subscriber }) => ({ ...proof, ...subscriber })),
    });
  });

  app.get('/payments/gcash/proofs/:id/evidence', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_VERIFY)] }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid proof ID.' } });
    const proof = (await db.select().from(gcashProofs).where(eq(gcashProofs.id, params.data.id)).limit(1))[0];
    if (!proof || !/^[0-9a-f-]+\.(png|jpg|pdf)$/.test(proof.evidenceKey)) {
      return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Proof evidence not found.' } });
    }
    try {
      const evidence = await readFile(join(proofDirectory, proof.evidenceKey));
      return reply.type(proof.contentType).header('content-disposition', 'inline').send(evidence);
    } catch {
      return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Proof evidence file not found.' } });
    }
  });

  app.post('/payments/gcash/proofs', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_CREATE)] }, async (request, reply) => {
    const fields: Record<string, string> = {};
    let proofBuffer: Buffer | null = null;
    let contentType = '';
    for await (const part of request.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'proof' || proofBuffer) {
          return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Provide exactly one proof file.' } });
        }
        proofBuffer = await part.toBuffer();
        contentType = part.mimetype;
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }
    const parsed = createGcashProofSchema.safeParse(fields);
    if (!parsed.success || !proofBuffer) {
      return reply.status(400).send({
        success: false,
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Valid account, amount, reference, and proof file are required.' },
      });
    }
    const extension = evidenceExtension(contentType, proofBuffer);
    if (!extension) {
      return reply.status(400).send({
        success: false,
        error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Proof must be a valid PNG, JPEG, or PDF file.' },
      });
    }
    const account = (await db.select({ id: serviceAccounts.id })
      .from(serviceAccounts).where(eq(serviceAccounts.id, parsed.data.serviceAccountId)).limit(1))[0];
    if (!account) return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Service account not found.' } });

    const evidenceKey = `${randomUUID()}.${extension}`;
    await mkdir(proofDirectory, { recursive: true });
    await writeFile(join(proofDirectory, evidenceKey), proofBuffer, { flag: 'wx' });
    const actor = request.actor!;
    try {
      const proof = await db.transaction(async (tx) => {
        const inserted = await tx.insert(gcashProofs).values({
          serviceAccountId: parsed.data.serviceAccountId,
          amountCentavos: parsed.data.amountCentavos,
          referenceNumber: parsed.data.referenceNumber,
          evidenceKey,
          contentType,
          submittedBy: actor.username,
        }).returning();
        const row = inserted[0];
        if (!row) throw new Error('Failed to record GCash proof.');
        await writeAudit(tx, {
          actorId: actor.id,
          actorUsername: actor.username,
          action: 'GCASH_PROOF_SUBMITTED',
          entity: 'gcash_proofs',
          entityId: row.id,
          reason: `Submitted GCash proof reference ${row.referenceNumber}`,
          newValues: { serviceAccountId: row.serviceAccountId, amountCentavos: row.amountCentavos },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
        return row;
      });
      return reply.status(201).send({ success: true, data: proof });
    } catch (error) {
      await rm(join(proofDirectory, evidenceKey), { force: true });
      throw error;
    }
  });

  app.post('/payments/gcash/proofs/:id/verify', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_VERIFY)] }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    if (!params.success) return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'Invalid proof ID.' } });
    const actor = request.actor!;
    try {
      const result = await db.transaction(async (tx) => {
        const proof = (await tx.select().from(gcashProofs).where(eq(gcashProofs.id, params.data.id)).for('update').limit(1))[0];
        if (!proof) return { kind: 'missing' as const };
        if (proof.status !== 'PENDING_VERIFICATION') return { kind: 'reviewed' as const };
        const duplicate = await tx.select({ id: payments.id }).from(payments).where(and(
          eq(payments.paymentMethod, 'GCASH'),
          sql`LOWER(${payments.referenceNumber}) = LOWER(${proof.referenceNumber})`,
          isNull(payments.voidedAt),
        )).limit(1);
        if (duplicate[0]) return { kind: 'duplicate' as const };

        const payment = await postPaymentInTransaction(tx, {
          serviceAccountId: proof.serviceAccountId,
          amountCentavos: proof.amountCentavos,
          paymentMethod: 'GCASH',
          referenceNumber: proof.referenceNumber,
        }, actor, { ip: request.ip, userAgent: request.headers['user-agent'] ?? null });
        const now = new Date();
        const updatedProof = (await tx.update(gcashProofs).set({
          status: 'VERIFIED',
          reviewedBy: actor.username,
          reviewedAt: now,
          paymentId: payment.id,
        }).where(eq(gcashProofs.id, proof.id)).returning())[0];
        if (!updatedProof) throw new Error('Failed to mark GCash proof verified.');
        await writeAudit(tx, {
          actorId: actor.id,
          actorUsername: actor.username,
          action: 'GCASH_PROOF_VERIFIED',
          entity: 'gcash_proofs',
          entityId: proof.id,
          reason: `Verified GCash reference ${proof.referenceNumber}`,
          newValues: { paymentId: payment.id, amountCentavos: proof.amountCentavos },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
        return { kind: 'success' as const, payment, proof: updatedProof };
      });

      if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'GCash proof not found.' } });
      if (result.kind === 'reviewed') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'GCash proof is no longer pending review.' } });
      if (result.kind === 'duplicate') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Duplicate verified GCash reference is blocked.' } });
      return reply.status(201).send({ success: true, data: { payment: result.payment, proof: result.proof } });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
        return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Duplicate verified GCash reference is blocked.' } });
      }
      throw error;
    }
  });

  app.post('/payments/gcash/proofs/:id/reject', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_VERIFY)] }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    const parsed = rejectGcashProofSchema.safeParse(request.body);
    if (!params.success || !parsed.success) {
      return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A valid proof ID and rejection reason are required.' } });
    }
    const actor = request.actor!;
    const result = await db.transaction(async (tx) => {
      const proof = (await tx.select().from(gcashProofs).where(eq(gcashProofs.id, params.data.id)).for('update').limit(1))[0];
      if (!proof) return { kind: 'missing' as const };
      if (proof.status !== 'PENDING_VERIFICATION') return { kind: 'reviewed' as const };
      const updated = (await tx.update(gcashProofs).set({
        status: 'REJECTED',
        reviewedBy: actor.username,
        reviewedAt: new Date(),
        reviewReason: parsed.data.reason,
      }).where(eq(gcashProofs.id, proof.id)).returning())[0];
      if (!updated) throw new Error('Failed to reject GCash proof.');
      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'GCASH_PROOF_REJECTED',
        entity: 'gcash_proofs',
        entityId: proof.id,
        reason: parsed.data.reason,
        newValues: { status: 'REJECTED', referenceNumber: proof.referenceNumber },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, proof: updated };
    });
    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'GCash proof not found.' } });
    if (result.kind === 'reviewed') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'GCash proof is no longer pending review.' } });
    return reply.send({ success: true, data: result.proof });
  });

  app.post('/payments', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_CREATE)] }, async (request, reply) => {
    const parsed = createPaymentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid payment payload',
          details: parsed.error.flatten(),
        },
      });
    }

    const payload = parsed.data;
    const actor = request.actor!;
    if (payload.manualAllocations &&
      !actor.roles.includes('SUPER_ADMIN') &&
      !actor.permissions.includes(PERMISSIONS.PAYMENT_ALLOCATE_MANUAL)) {
      return reply.status(403).send({
        success: false,
        error: { code: ERROR_CODES.FORBIDDEN, message: 'Manual allocation permission is required.' },
      });
    }
    if (payload.paymentMethod === 'GCASH') {
      return reply.status(409).send({
        success: false,
        error: {
          code: ERROR_CODES.CONFLICT,
          message: 'GCash payments cannot be posted directly. Submit payment evidence and have an authorized verifier approve it.',
        },
      });
    }

    const account = await db.select().from(serviceAccounts).where(eq(serviceAccounts.id, payload.serviceAccountId)).limit(1);
    const existingAccount = account[0];
    if (!existingAccount) {
      return reply.status(404).send({
        success: false,
        error: {
          code: ERROR_CODES.NOT_FOUND,
          message: 'Service account not found.',
        },
      });
    }

    let paymentResult;
    try {
      paymentResult = await db.transaction((tx) => postPaymentInTransaction(
        tx,
        payload,
        actor,
        { ip: request.ip, userAgent: request.headers['user-agent'] ?? null },
      ));
    } catch (error) {
      if (error instanceof ManualAllocationError) {
        return reply.status(400).send({
          success: false,
          error: { code: ERROR_CODES.VALIDATION_ERROR, message: error.message },
        });
      }
      throw error;
    }

    return reply.status(201).send({
      success: true,
      data: paymentResult,
    });
  });

  app.post('/payments/:id/reverse', { preHandler: [requirePermission(PERMISSIONS.PAYMENT_REVERSE)] }, async (request, reply) => {
    const params = idParamSchema.safeParse(request.params);
    const parsed = reversePaymentSchema.safeParse(request.body);
    if (!params.success || !parsed.success) {
      return reply.status(400).send({ success: false, error: { code: ERROR_CODES.VALIDATION_ERROR, message: 'A valid payment ID and reversal reason are required.' } });
    }
    const actor = request.actor!;
    const result = await db.transaction(async (tx) => {
      const payment = (await tx.select().from(payments).where(eq(payments.id, params.data.id)).for('update').limit(1))[0];
      if (!payment) return { kind: 'missing' as const };
      if (payment.voidedAt) return { kind: 'reversed' as const };

      const account = (await tx.select({ id: serviceAccounts.id })
        .from(serviceAccounts)
        .where(eq(serviceAccounts.id, payment.serviceAccountId))
        .for('update')
        .limit(1))[0];
      if (!account) return { kind: 'missing' as const };
      const allocations = await tx.select().from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, payment.id)).for('update');
      const creditToRemove = BigInt(payment.advanceCentavos);

      const invoiceUpdates: Array<{ id: string; paid: bigint; balance: bigint; status: 'OPEN' | 'PARTIAL' | 'PAID' }> = [];
      for (const allocation of allocations) {
        const invoice = (await tx.select().from(invoices).where(eq(invoices.id, allocation.invoiceId)).for('update').limit(1))[0];
        if (!invoice) throw new Error(`Invoice ${allocation.invoiceId} no longer exists.`);
        const paid = BigInt(invoice.paidAmountCentavos) - BigInt(allocation.allocatedCentavos);
        const balance = BigInt(invoice.balanceCentavos) + BigInt(allocation.allocatedCentavos);
        if (paid < 0n || balance > BigInt(Number.MAX_SAFE_INTEGER)) {
          throw new Error(`Reversal would create an invalid balance for ${invoice.invoiceNumber}.`);
        }
        invoiceUpdates.push({
          id: invoice.id,
          paid,
          balance,
          status: balance === 0n ? 'PAID' : paid === 0n ? 'OPEN' : 'PARTIAL',
        });
      }

      const credit = (await tx.select().from(advanceBalance)
        .where(eq(advanceBalance.serviceAccountId, payment.serviceAccountId)).for('update').limit(1))[0];
      const existingCredit = BigInt(credit?.balanceCentavos ?? 0);
      if (existingCredit < creditToRemove) return { kind: 'credit-applied' as const };

      for (const update of invoiceUpdates) {
        await tx.update(invoices).set({
          paidAmountCentavos: Number(update.paid),
          balanceCentavos: Number(update.balance),
          status: update.status,
        }).where(eq(invoices.id, update.id));
      }
      if (credit && creditToRemove > 0n) {
        await tx.update(advanceBalance).set({
          balanceCentavos: Number(existingCredit - creditToRemove),
          updatedAt: new Date(),
        }).where(eq(advanceBalance.serviceAccountId, payment.serviceAccountId));
      }

      const now = new Date();
      const updatedPayment = (await tx.update(payments).set({
        voidedAt: now,
        voidedBy: actor.username,
        voidReason: parsed.data.reason,
      }).where(eq(payments.id, payment.id)).returning())[0];
      if (!updatedPayment) throw new Error('Failed to void payment.');
      await tx.insert(paymentReversals).values({
        paymentId: payment.id,
        amountCentavos: payment.amountCentavos,
        reason: parsed.data.reason,
        reversedBy: actor.username,
        reversedAt: now,
      });
      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'PAYMENT_REVERSED',
        entity: 'payments',
        entityId: payment.id,
        reason: parsed.data.reason,
        oldValues: { voidedAt: null, amountCentavos: payment.amountCentavos },
        newValues: { voidedAt: now.toISOString(), reversalAmountCentavos: payment.amountCentavos },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return { kind: 'success' as const, payment: updatedPayment };
    });

    if (result.kind === 'missing') return reply.status(404).send({ success: false, error: { code: ERROR_CODES.NOT_FOUND, message: 'Payment not found.' } });
    if (result.kind === 'reversed') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Payment is already reversed.' } });
    if (result.kind === 'credit-applied') return reply.status(409).send({ success: false, error: { code: ERROR_CODES.CONFLICT, message: 'Advance credit has already been applied; reconcile that credit before reversing this payment.' } });
    return reply.send({ success: true, data: { payment: result.payment } });
  });
}
