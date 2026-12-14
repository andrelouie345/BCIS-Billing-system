import { FastifyInstance } from 'fastify';
import { and, desc, eq, inArray, lte } from 'drizzle-orm';
import { z } from 'zod';
import {
  DatabaseInstance,
  advanceApplications,
  advanceBalance,
  invoiceLineItems,
  invoices,
  numberCounters,
  serviceAccounts,
  servicePlans,
  subscribers,
} from '@bcis/database';
import { billingGenerationSchema, ERROR_CODES, PERMISSIONS, paginationQuerySchema } from '@bcis/shared';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';
import { deriveInvoiceStatus, getGracePeriodDays } from '../services/invoice-status.js';

const invoiceQuerySchema = paginationQuerySchema.extend({
  serviceAccountId: z.string().uuid().optional(),
});

export function registerBillingRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/billing/invoices', { preHandler: [requirePermission(PERMISSIONS.INVOICE_VIEW)] }, async (request, reply) => {
    const query = invoiceQuerySchema.parse(request.query);
    const offset = (query.page - 1) * query.limit;

    const rows = await db
      .select({
        id: invoices.id,
        invoiceNumber: invoices.invoiceNumber,
        dueDate: invoices.dueDate,
        totalAmountCentavos: invoices.totalAmountCentavos,
        paidAmountCentavos: invoices.paidAmountCentavos,
        balanceCentavos: invoices.balanceCentavos,
        status: invoices.status,
        postedAt: invoices.postedAt,
        serviceAccountId: invoices.serviceAccountId,
        serviceAccountNumber: serviceAccounts.accountNumber,
        subscriberNumber: subscribers.accountNumber,
        subscriberFirstName: subscribers.firstName,
        subscriberLastName: subscribers.lastName,
      })
      .from(invoices)
      .innerJoin(serviceAccounts, eq(invoices.serviceAccountId, serviceAccounts.id))
      .innerJoin(subscribers, eq(invoices.subscriberId, subscribers.id))
      .where(query.serviceAccountId ? eq(invoices.serviceAccountId, query.serviceAccountId) : undefined)
      .orderBy(desc(invoices.postedAt))
      .limit(query.limit)
      .offset(offset);

    const gracePeriodDays = await getGracePeriodDays(db);
    const currentDate = new Date();

    return reply.send({
      success: true,
      data: rows.map((row) => ({ ...row, status: deriveInvoiceStatus(row, gracePeriodDays, currentDate) })),
      pagination: {
        page: query.page,
        limit: query.limit,
      },
    });
  });

  app.post('/billing/generate', { preHandler: [requirePermission(PERMISSIONS.BILLING_GENERATE)] }, async (request, reply) => {
    const parseResult = billingGenerationSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid billing generation payload',
          details: parseResult.error.flatten(),
        },
      });
    }

    const payload = parseResult.data;
    const actor = request.actor!;

    const [yearRaw, monthRaw] = payload.billingPeriod.split('-');
    const year = Number(yearRaw);
    const month = Number(monthRaw);

    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'billingPeriod must be a valid YYYY-MM value',
        },
      });
    }

    const periodStart = new Date(Date.UTC(year, month - 1, 1));
    const periodEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dueDate = new Date(Date.UTC(year, month - 1, Math.min(payload.dueDay, lastDayOfMonth)));

    const periodStartDate = periodStart.toISOString().slice(0, 10);
    const periodEndDate = periodEnd.toISOString().slice(0, 10);
    const eligibleStatus = payload.includeSuspended
      ? inArray(serviceAccounts.status, ['ACTIVE', 'SUSPENDED'])
      : eq(serviceAccounts.status, 'ACTIVE');
    const createdInvoices = await db.transaction(async (tx) => {
      const eligibleAccounts = await tx
        .select({
          account: serviceAccounts,
          subscriber: subscribers,
          plan: servicePlans,
        })
        .from(serviceAccounts)
        .innerJoin(subscribers, eq(subscribers.id, serviceAccounts.subscriberId))
        .innerJoin(servicePlans, eq(servicePlans.id, serviceAccounts.planId))
        .where(and(eligibleStatus, lte(serviceAccounts.billingStartDate, periodEndDate)));

      const generated: Array<{ id: string; invoiceNumber: string; serviceAccountId: string }> = [];
      const counterSeries = `invoice-${year}`;
      let counter = (await tx
        .select()
        .from(numberCounters)
        .where(eq(numberCounters.seriesName, counterSeries))
        .for('update')
        .limit(1))[0];

      for (const entry of eligibleAccounts) {
        await tx
          .select({ id: serviceAccounts.id })
          .from(serviceAccounts)
          .where(eq(serviceAccounts.id, entry.account.id))
          .for('update');

        const existingInvoice = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(
            and(
              eq(invoices.serviceAccountId, entry.account.id),
              eq(invoices.billingPeriodStart, periodStartDate),
              eq(invoices.billingPeriodEnd, periodEndDate)
            )
          )
          .limit(1);

        if (existingInvoice[0]) continue;

        if (!counter) {
          await tx.insert(numberCounters).values({
            seriesName: counterSeries,
            prefix: `INV-${year}-`,
            currentValue: 0n,
            padding: 6,
            description: `Invoice sequence for ${year}`,
          }).onConflictDoNothing();
          counter = (await tx
            .select()
            .from(numberCounters)
            .where(eq(numberCounters.seriesName, counterSeries))
            .for('update')
            .limit(1))[0];
        }
        if (!counter) throw new Error(`Invoice counter '${counterSeries}' could not be allocated.`);

        const nextCounterValue = counter.currentValue + 1n;
        const invoiceNumber = `${counter.prefix}${nextCounterValue.toString().padStart(counter.padding, '0')}`;
        const principalCentavos = BigInt(entry.plan.monthlyRateCentavos);
        const activationMonth = String(entry.account.billingStartDate).slice(0, 7);
        const activationCentavos = activationMonth === payload.billingPeriod
          ? BigInt(entry.account.activationRateCentavos)
          : 0n;
        const totalCentavos = principalCentavos + activationCentavos;
        if (totalCentavos > BigInt(Number.MAX_SAFE_INTEGER)) {
          throw new Error(`Invoice total for service account ${entry.account.accountNumber} exceeds the supported range.`);
        }
        const totalAmountCentavos = Number(totalCentavos);

        const invoiceRows = await tx
          .insert(invoices)
          .values({
            invoiceNumber,
            serviceAccountId: entry.account.id,
            subscriberId: entry.subscriber.id,
            planId: entry.plan.id,
            billingPeriodStart: periodStartDate,
            billingPeriodEnd: periodEndDate,
            dueDate: dueDate.toISOString().slice(0, 10),
            principalCentavos: Number(principalCentavos),
            penaltyCentavos: 0,
            discountCentavos: 0,
            totalAmountCentavos,
            paidAmountCentavos: 0,
            balanceCentavos: totalAmountCentavos,
            status: 'OPEN',
            postedBy: actor.username,
            notes: 'Generated by billing cycle',
          })
          .returning();

        const insertedInvoice = invoiceRows[0];
        if (!insertedInvoice) throw new Error(`Invoice for ${entry.account.accountNumber} was not created.`);

        const credit = (await tx.select().from(advanceBalance)
          .where(eq(advanceBalance.serviceAccountId, entry.account.id))
          .for('update')
          .limit(1))[0];
        let appliedCreditCentavos = 0n;
        if (credit && credit.balanceCentavos > 0) {
          const availableCredit = BigInt(credit.balanceCentavos);
          appliedCreditCentavos = availableCredit < totalCentavos ? availableCredit : totalCentavos;
          const remainingInvoiceCentavos = totalCentavos - appliedCreditCentavos;
          const remainingCreditCentavos = availableCredit - appliedCreditCentavos;
          await tx.update(advanceBalance).set({
            balanceCentavos: Number(remainingCreditCentavos),
            updatedAt: new Date(),
          }).where(eq(advanceBalance.serviceAccountId, entry.account.id));
          await tx.update(invoices).set({
            paidAmountCentavos: Number(appliedCreditCentavos),
            balanceCentavos: Number(remainingInvoiceCentavos),
            status: remainingInvoiceCentavos === 0n ? 'PAID' : 'PARTIAL',
          }).where(eq(invoices.id, insertedInvoice.id));
          await tx.insert(advanceApplications).values({
            advanceBalanceId: credit.id,
            invoiceId: insertedInvoice.id,
            amountCentavos: Number(appliedCreditCentavos),
            appliedBy: actor.username,
          });
        }

        const lineItems: Array<typeof invoiceLineItems.$inferInsert> = [{
          invoiceId: insertedInvoice.id,
          description: `${entry.plan.name} subscription`,
          amountCentavos: Number(principalCentavos),
          type: 'subscription',
        }];
        if (activationCentavos > 0n) {
          lineItems.push({
            invoiceId: insertedInvoice.id,
            description: `${entry.plan.name} activation`,
            amountCentavos: Number(activationCentavos),
            type: 'activation',
          });
        }
        await tx.insert(invoiceLineItems).values(lineItems);

        generated.push({
          id: insertedInvoice.id,
          invoiceNumber: insertedInvoice.invoiceNumber,
          serviceAccountId: insertedInvoice.serviceAccountId,
        });
        counter = { ...counter, currentValue: nextCounterValue };

        await writeAudit(tx, {
          actorId: actor.id,
          actorUsername: actor.username,
          action: 'INVOICE_GENERATED',
          entity: 'invoices',
          entityId: insertedInvoice.id,
          reason: `Generated invoice ${insertedInvoice.invoiceNumber} for billing period ${payload.billingPeriod}`,
          newValues: {
            invoiceNumber: insertedInvoice.invoiceNumber,
            serviceAccountId: insertedInvoice.serviceAccountId,
            totalAmountCentavos: insertedInvoice.totalAmountCentavos,
            advanceAppliedCentavos: appliedCreditCentavos.toString(),
          },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
      }

      if (counter) {
        await tx
          .update(numberCounters)
          .set({ currentValue: counter.currentValue, updatedAt: new Date() })
          .where(eq(numberCounters.seriesName, counterSeries));
      }

      return generated;
    });

    return reply.status(201).send({
      success: true,
      data: {
        period: payload.billingPeriod,
        generated: createdInvoices,
        count: createdInvoices.length,
      },
    });
  });
}
