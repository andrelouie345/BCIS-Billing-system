import { FastifyInstance } from 'fastify';
import { desc, eq, inArray } from 'drizzle-orm';
import { DatabaseInstance, numberCounters, serviceAccounts, serviceEvents, servicePlans, subscribers } from '@bcis/database';
import { createSubscriberSchema, ERROR_CODES, listSubscribersQuerySchema, PERMISSIONS } from '@bcis/shared';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

type SubscriberTransaction = Parameters<Parameters<DatabaseInstance['transaction']>[0]>[0];

async function allocateAccountNumber(
  tx: SubscriberTransaction,
  seriesName: string,
  prefix: string,
  description: string,
): Promise<string> {
  await tx.insert(numberCounters).values({
    seriesName,
    prefix,
    currentValue: 0n,
    padding: 6,
    description,
  }).onConflictDoNothing();
  const counter = (await tx.select().from(numberCounters)
    .where(eq(numberCounters.seriesName, seriesName)).for('update').limit(1))[0];
  if (!counter) throw new Error(`Account number counter '${seriesName}' could not be allocated.`);
  const nextValue = counter.currentValue + 1n;
  await tx.update(numberCounters).set({ currentValue: nextValue, updatedAt: new Date() })
    .where(eq(numberCounters.seriesName, seriesName));
  return `${counter.prefix}${nextValue.toString().padStart(counter.padding, '0')}`;
}

export function registerSubscriberRoutes(app: FastifyInstance, db: DatabaseInstance) {
  app.get('/subscribers', { preHandler: [requirePermission(PERMISSIONS.SUBSCRIBER_VIEW)] }, async (request, reply) => {
    const parseResult = listSubscribersQuerySchema.safeParse(request.query);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid subscriber query',
          details: parseResult.error.flatten(),
        },
      });
    }

    const rows = await db
      .select()
      .from(subscribers)
      .orderBy(desc(subscribers.createdAt))
      .limit(parseResult.data.limit);
    const subscriberIds = rows.map((subscriber) => subscriber.id);
    const accountRows = subscriberIds.length
      ? await db
          .select({
            id: serviceAccounts.id,
            accountNumber: serviceAccounts.accountNumber,
            subscriberId: serviceAccounts.subscriberId,
            status: serviceAccounts.status,
            billingDueDay: serviceAccounts.billingDueDay,
            billingStartDate: serviceAccounts.billingStartDate,
            planCode: servicePlans.code,
            planName: servicePlans.name,
          })
          .from(serviceAccounts)
          .leftJoin(servicePlans, eq(serviceAccounts.planId, servicePlans.id))
          .where(inArray(serviceAccounts.subscriberId, subscriberIds))
      : [];

    const accountsBySubscriber = new Map<string, typeof accountRows>();
    for (const account of accountRows) {
      const group = accountsBySubscriber.get(account.subscriberId) ?? [];
      group.push(account);
      accountsBySubscriber.set(account.subscriberId, group);
    }

    return reply.send({
      success: true,
      data: rows.map((subscriber) => ({
        ...subscriber,
        serviceAccounts: accountsBySubscriber.get(subscriber.id) ?? [],
      })),
    });
  });

  app.post('/subscribers', { preHandler: [requirePermission(PERMISSIONS.SUBSCRIBER_MANAGE)] }, async (request, reply) => {
    const parseResult = createSubscriberSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid subscriber payload',
          details: parseResult.error.flatten(),
        },
      });
    }

    const payload = parseResult.data;
    const actor = request.actor!;

    const result = await db.transaction(async (tx) => {
      const subscriberNumber = await allocateAccountNumber(
        tx,
        'subscriber',
        'SUB-',
        'Subscriber account number sequence',
      );
      const subscriberRows = await tx
        .insert(subscribers)
        .values({
          accountNumber: subscriberNumber,
          firstName: payload.firstName,
          lastName: payload.lastName,
          middleName: payload.middleName ?? null,
          primaryPhone: payload.primaryPhone ?? null,
          secondaryPhone: payload.secondaryPhone ?? null,
          email: payload.email || null,
          street: payload.street ?? null,
          barangay: payload.barangay ?? null,
          municipality: payload.municipality ?? 'Malaybalay City',
          province: payload.province ?? 'Bukidnon',
          collectionAreaId: payload.collectionAreaId ?? null,
          status: payload.status,
          notes: payload.notes ?? null,
        })
        .returning();

      const createdSubscriber = subscriberRows[0];
      if (!createdSubscriber) {
        throw new Error('Failed to create subscriber record.');
      }

      const createdAccounts = [] as Array<NonNullable<typeof serviceAccounts.$inferSelect>>;
      for (const account of payload.serviceAccounts) {
        const planRow = await tx
          .select()
          .from(servicePlans)
          .where(eq(servicePlans.code, account.planCode))
          .limit(1);

        const plan = planRow[0];
        if (!plan) {
          throw new Error(`Plan code '${account.planCode}' was not found.`);
        }

        const serviceAccountNumber = await allocateAccountNumber(
          tx,
          'service_account',
          'SRV-',
          'Service account number sequence',
        );
        const accountRows = await tx
          .insert(serviceAccounts)
          .values({
            accountNumber: serviceAccountNumber,
            subscriberId: createdSubscriber.id,
            planId: plan.id,
            collectionAreaId: payload.collectionAreaId ?? null,
            billingDueDay: account.billingDueDay,
            billingStartDate: account.billingStartDate,
            serviceStreet: account.serviceStreet ?? payload.street ?? null,
            serviceBarangay: account.serviceBarangay ?? payload.barangay ?? null,
            serviceMunicipality: account.serviceMunicipality ?? payload.municipality ?? 'Malaybalay City',
            activationRateCentavos: account.activationRateCentavos,
            status: account.status,
            notes: account.notes ?? null,
          })
          .returning();

        const createdAccount = accountRows[0];
        if (!createdAccount) {
          throw new Error('Failed to create service account record.');
        }

        await tx.insert(serviceEvents).values({
          serviceAccountId: createdAccount.id,
          eventType: 'CREATED',
          fromStatus: null,
          toStatus: account.status,
          reason: 'Subscriber created',
          performedBy: actor.username,
          notes: 'Initial service account creation',
        });

        createdAccounts.push(createdAccount);
      }

      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'SUBSCRIBER_CREATED',
        entity: 'subscribers',
        entityId: createdSubscriber.id,
        reason: `Created subscriber ${createdSubscriber.accountNumber}`,
        newValues: {
          subscriber: {
            id: createdSubscriber.id,
            accountNumber: createdSubscriber.accountNumber,
            firstName: payload.firstName,
            lastName: payload.lastName,
          },
          serviceAccounts: createdAccounts.map((account) => ({ id: account.id, accountNumber: account.accountNumber })),
        },
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return {
        subscriber: createdSubscriber,
        serviceAccounts: createdAccounts,
      };
    });

    return reply.status(201).send({
      success: true,
      data: result,
    });
  });
}
