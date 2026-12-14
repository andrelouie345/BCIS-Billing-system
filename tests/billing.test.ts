import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../apps/api/src/app.js';
import { advanceApplications, advanceBalance, invoiceLineItems, invoices, roles, userRoles, users } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { SYSTEM_ROLES } from '@bcis/shared';

describe('Phase 4 - Billing generation', () => {
  const { app, db, client } = buildApp();
  const unique = Date.now().toString();
  const username = `phase4_${unique}`;
  const planCode = `P4-${unique}`;
  const activationPlanCode = `P4A-${unique}`;
  let adminToken = '';
  let serviceAccountId = '';
  let serviceAccountNumber = '';
  let activationServiceAccountId = '';

  beforeAll(async () => {
    await db.insert(roles).values({
      code: SYSTEM_ROLES.SUPER_ADMIN,
      name: SYSTEM_ROLES.SUPER_ADMIN,
      isSystem: true,
    }).onConflictDoNothing();

    const passwordHash = await hashPasswordHelper('Phase4Password123!');
    const userRows = await db.insert(users).values({
      username,
      fullName: 'Phase 4 Test Admin',
      email: `${username}@test.local`,
      passwordHash,
      isActive: true,
    }).returning();
    const user = userRows[0]!;
    const role = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
    await db.insert(userRoles).values({ userId: user.id, roleId: role.id });

    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username, password: 'Phase4Password123!' },
    });
    expect(login.statusCode).toBe(200);
    adminToken = JSON.parse(login.body).token;

    const plan = await app.inject({
      method: 'POST',
      url: '/plans',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: planCode,
        name: 'Phase 4 Test Plan',
        serviceType: 'INTERNET',
        monthlyRateCentavos: 125000,
        installationFeeCentavos: 0,
      },
    });
    expect(plan.statusCode).toBe(201);

    const activationPlan = await app.inject({
      method: 'POST',
      url: '/plans',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: activationPlanCode,
        name: 'Phase 4 Activation Plan',
        serviceType: 'INTERNET',
        monthlyRateCentavos: 125000,
        installationFeeCentavos: 25000,
      },
    });
    expect(activationPlan.statusCode).toBe(201);

    const subscriber = await app.inject({
      method: 'POST',
      url: '/subscribers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Phase',
        lastName: 'Four',
        serviceAccounts: [{
          planCode,
          billingStartDate: '2026-01-01',
          billingDueDay: 15,
          status: 'ACTIVE',
        }],
      },
    });
    expect(subscriber.statusCode).toBe(201);
    serviceAccountId = JSON.parse(subscriber.body).data.serviceAccounts[0].id;
    serviceAccountNumber = JSON.parse(subscriber.body).data.serviceAccounts[0].accountNumber;

    const activationSubscriber = await app.inject({
      method: 'POST',
      url: '/subscribers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Activation',
        lastName: 'Test',
        serviceAccounts: [{
          planCode: activationPlanCode,
          billingStartDate: '2026-10-10',
          billingDueDay: 15,
          activationRateCentavos: 25000,
          status: 'ACTIVE',
        }],
      },
    });
    expect(activationSubscriber.statusCode).toBe(201);
    activationServiceAccountId = JSON.parse(activationSubscriber.body).data.serviceAccounts[0].id;
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('bills active service accounts that started before the billing period', async () => {
    const unauthorizedReport = await app.inject({ method: 'GET', url: '/reports/receivables' });
    expect(unauthorizedReport.statusCode).toBe(401);

    const response = await app.inject({
      method: 'POST',
      url: '/billing/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { billingPeriod: '2026-10', dueDay: 15 },
    });

    expect(response.statusCode).toBe(201);
    const body = JSON.parse(response.body);

    const repeated = await app.inject({
      method: 'POST',
      url: '/billing/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { billingPeriod: '2026-10', dueDay: 15 },
    });
    const repeatedBody = JSON.parse(repeated.body);
    expect(repeatedBody.data.generated.some(
      (invoice: { serviceAccountId: string }) => invoice.serviceAccountId === serviceAccountId,
    )).toBe(false);

    const invoiceList = await app.inject({
      method: 'GET',
      url: '/billing/invoices?page=1&limit=100',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(invoiceList.statusCode).toBe(200);
    const listedInvoice = JSON.parse(invoiceList.body).data.find(
      (invoice: { serviceAccountId: string }) => invoice.serviceAccountId === serviceAccountId,
    );
    expect(listedInvoice).toBeDefined();
    expect(listedInvoice.invoiceNumber).toMatch(/^INV-2026-\d{6}$/);
    expect(listedInvoice.subscriberNumber).toBeDefined();
    expect(listedInvoice.serviceAccountNumber).toBeDefined();

    const activationInvoice = (await db.select().from(invoices).where(eq(invoices.serviceAccountId, activationServiceAccountId)).limit(1))[0];
    expect(activationInvoice?.totalAmountCentavos).toBe(150000);
    const activationLines = await db.select().from(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, activationInvoice!.id));
    expect(activationLines.some((line) => line.type === 'activation' && line.amountCentavos === 25000)).toBe(true);

    const overpayment = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        serviceAccountId: activationServiceAccountId,
        amountCentavos: 175000,
        paymentMethod: 'CASH',
        paymentDate: '2026-10-15',
      },
    });
    expect(overpayment.statusCode).toBe(201);
    expect(JSON.parse(overpayment.body).data.advanceCentavos).toBe(25000);

    const novemberRun = await app.inject({
      method: 'POST',
      url: '/billing/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { billingPeriod: '2026-11', dueDay: 15 },
    });
    expect(novemberRun.statusCode).toBe(201);
    const novemberInvoice = (await db.select().from(invoices)
      .where(eq(invoices.serviceAccountId, activationServiceAccountId))
      .orderBy(invoices.billingPeriodStart)).find((invoice) => invoice.billingPeriodStart === '2026-11-01');
    expect(novemberInvoice?.totalAmountCentavos).toBe(125000);
    expect(novemberInvoice?.paidAmountCentavos).toBe(25000);
    expect(novemberInvoice?.balanceCentavos).toBe(100000);
    const remainingCredit = (await db.select().from(advanceBalance)
      .where(eq(advanceBalance.serviceAccountId, activationServiceAccountId)).limit(1))[0];
    expect(remainingCredit?.balanceCentavos).toBe(0);
    const applications = await db.select().from(advanceApplications)
      .where(eq(advanceApplications.invoiceId, novemberInvoice!.id));
    expect(applications).toHaveLength(1);
    expect(applications[0]?.amountCentavos).toBe(25000);

    const receivables = await app.inject({
      method: 'GET',
      url: '/reports/receivables?page=1&limit=100',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(receivables.statusCode).toBe(200);
    const report = JSON.parse(receivables.body);
    expect(BigInt(report.summary.totalOpenCentavos)).toBeGreaterThan(0n);
    expect(report.data.some(
      (invoice: { serviceAccountId: string }) => invoice.serviceAccountId === serviceAccountId,
    )).toBe(true);
    expect(body.data.period).toBe('2026-10');

    const exportData = await app.inject({
      method: 'GET',
      url: '/reports/receivables/export-data',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(exportData.statusCode).toBe(200);
    const exportReport = JSON.parse(exportData.body);
    expect(exportReport.data.some(
      (invoice: { serviceAccountNumber: string }) => invoice.serviceAccountNumber === serviceAccountNumber,
    )).toBe(true);
    expect(exportReport.summary.totalOpenCentavos).toBeDefined();
  });
});
