import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../apps/api/src/app.js';
import { advanceBalance, gcashProofs, invoices, payments, permissions, rolePermissions, roles, userRoles, users } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { PERMISSIONS, SYSTEM_ROLES } from '@bcis/shared';

function proofMultipart(fields: Record<string, string>, boundary: string): Buffer {
  const fieldParts = Object.entries(fields).map(([name, value]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`),
  );
  const proofData = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=', 'base64');
  const fileHeader = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="proof"; filename="proof.png"\r\nContent-Type: image/png\r\n\r\n`);
  return Buffer.concat([...fieldParts, fileHeader, proofData, Buffer.from(`\r\n--${boundary}--\r\n`)]);
}

describe('Phase 5 - Payment posting', () => {
  const { app, db, client } = buildApp();
  const unique = Date.now().toString();
  const username = `phase5_${unique}`;
  const planCode = `P5-${unique}`;
  let adminToken = '';
  let serviceAccountId = '';
  let cashPaymentId = '';
  let remittanceId = '';
  let noManualUser = '';

  beforeAll(async () => {
    await db.insert(roles).values({
      code: SYSTEM_ROLES.SUPER_ADMIN,
      name: SYSTEM_ROLES.SUPER_ADMIN,
      isSystem: true,
    }).onConflictDoNothing();

    const passwordHash = await hashPasswordHelper('Phase5Password123!');
    const userRows = await db.insert(users).values({
      username,
      fullName: 'Phase 5 Test Admin',
      email: `${username}@test.local`,
      passwordHash,
      isActive: true,
    }).returning();
    const user = userRows[0]!;
    const collectorId = user.id;
    const role = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
    await db.insert(userRoles).values({ userId: user.id, roleId: role.id });
    const restrictedRoleCode = `PHASE5_NO_MANUAL_${unique}`;
    const restrictedRole = (await db.insert(roles).values({
      code: restrictedRoleCode,
      name: restrictedRoleCode,
      isSystem: false,
    }).returning())[0]!;
    const createPermission = (await db.insert(permissions).values({
      key: PERMISSIONS.PAYMENT_CREATE,
      name: 'Receive Payment',
      module: 'payments',
      description: 'Test payment-create-only role',
    }).onConflictDoNothing().returning())[0] ?? (await db.select().from(permissions).where(eq(permissions.key, PERMISSIONS.PAYMENT_CREATE)).limit(1))[0]!;
    await db.insert(rolePermissions).values({ roleId: restrictedRole.id, permissionId: createPermission.id });

    noManualUser = `phase5_limited_${unique}`;
    const limitedUser = (await db.insert(users).values({
      username: noManualUser,
      fullName: 'Phase 5 Limited Cashier',
      email: `${noManualUser}@test.local`,
      passwordHash,
      isActive: true,
    }).returning())[0]!;
    await db.insert(userRoles).values({ userId: limitedUser.id, roleId: restrictedRole.id });

    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username, password: 'Phase5Password123!' },
    });
    expect(login.statusCode).toBe(200);
    adminToken = JSON.parse(login.body).token;

    const staleTestProofs = await db.select().from(gcashProofs)
      .where(eq(gcashProofs.status, 'PENDING_VERIFICATION'));
    for (const proof of staleTestProofs.filter((item) => item.submittedBy.startsWith('phase5_'))) {
      const rejected = await app.inject({
        method: 'POST',
        url: `/payments/gcash/proofs/${proof.id}/reject`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { reason: 'Stale synthetic integration-test proof' },
      });
      expect(rejected.statusCode).toBe(200);
    }

    const plan = await app.inject({
      method: 'POST',
      url: '/plans',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: planCode,
        name: 'Phase 5 Test Plan',
        serviceType: 'INTERNET',
        monthlyRateCentavos: 125000,
        installationFeeCentavos: 0,
      },
    });
    expect(plan.statusCode).toBe(201);

    const subscriber = await app.inject({
      method: 'POST',
      url: '/subscribers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Phase',
        lastName: 'Five',
        serviceAccounts: [{ planCode, billingStartDate: '2026-01-01', billingDueDay: 15, status: 'ACTIVE' }],
      },
    });
    expect(subscriber.statusCode).toBe(201);
    serviceAccountId = JSON.parse(subscriber.body).data.serviceAccounts[0].id;

    const billing = await app.inject({
      method: 'POST',
      url: '/billing/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { billingPeriod: '2026-10', dueDay: 15 },
    });
    expect(billing.statusCode).toBe(201);

    const batch = await app.inject({
      method: 'POST',
      url: '/collections/batches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        collectorId,
        collectionDate: '2026-10-11',
        expectedCentavos: 150000,
        serviceAccountIds: [serviceAccountId],
      },
    });
    expect(batch.statusCode).toBe(201);
    remittanceId = JSON.parse(batch.body).data.id;
    const dispatch = await app.inject({
      method: 'POST',
      url: `/collections/batches/${remittanceId}/dispatch`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(dispatch.statusCode).toBe(200);
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('requires proof review, blocks duplicate references, and supports a linked reversal', async () => {
    const boundary = `phase5-${unique}`;
    const response = await app.inject({
      method: 'POST',
      url: '/payments/gcash/proofs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: proofMultipart({
        serviceAccountId,
        amountCentavos: '50000',
        referenceNumber: `PHASE5-${unique}`,
      }, boundary),
    });

    expect(response.statusCode).toBe(201);
    const proof = JSON.parse(response.body).data;
    expect(proof.status).toBe('PENDING_VERIFICATION');
    expect(proof.paymentId).toBeNull();

    const pending = await app.inject({
      method: 'GET',
      url: '/payments/gcash/proofs?status=PENDING_VERIFICATION',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(pending.statusCode).toBe(200);
    expect(JSON.parse(pending.body).data.some((item: { id: string }) => item.id === proof.id)).toBe(true);

    const evidence = await app.inject({
      method: 'GET',
      url: `/payments/gcash/proofs/${proof.id}/evidence`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(evidence.statusCode).toBe(200);
    expect(evidence.headers['content-type']).toContain('image/png');

    const verified = await app.inject({
      method: 'POST',
      url: `/payments/gcash/proofs/${proof.id}/verify`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(verified.statusCode).toBe(201);
    const posted = JSON.parse(verified.body).data.payment;
    expect(posted.paymentMethod).toBe('GCASH');
    expect(posted.amountCentavos).toBe(50000);
    expect(JSON.parse(verified.body).data.proof.status).toBe('VERIFIED');

    const duplicateBoundary = `phase5-duplicate-${unique}`;
    const duplicate = await app.inject({
      method: 'POST',
      url: '/payments/gcash/proofs',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${duplicateBoundary}`,
      },
      payload: proofMultipart({
        serviceAccountId,
        amountCentavos: '10000',
        referenceNumber: `phase5-${unique}`,
      }, duplicateBoundary),
    });
    expect(duplicate.statusCode).toBe(201);
    const duplicateProofId = JSON.parse(duplicate.body).data.id;
    const blocked = await app.inject({
      method: 'POST',
      url: `/payments/gcash/proofs/${duplicateProofId}/verify`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(blocked.statusCode).toBe(409);

    const rejected = await app.inject({
      method: 'POST',
      url: `/payments/gcash/proofs/${duplicateProofId}/reject`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: 'Duplicate reference' },
    });
    expect(rejected.statusCode).toBe(200);
    expect(JSON.parse(rejected.body).data.status).toBe('REJECTED');

    const reversal = await app.inject({
      method: 'POST',
      url: `/payments/${posted.id}/reverse`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: 'Test reversal of verified proof' },
    });
    expect(reversal.statusCode).toBe(200);
    expect(JSON.parse(reversal.body).data.payment.voidedAt).toBeTruthy();
    const accountInvoice = (await db.select().from(invoices).where(eq(invoices.serviceAccountId, serviceAccountId)).limit(1))[0];
    expect(accountInvoice?.balanceCentavos).toBe(125000);
  });

  it('still rejects direct GCash posting without proof verification', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        serviceAccountId,
        amountCentavos: 10000,
        paymentMethod: 'GCASH',
        referenceNumber: `DIRECT-${unique}`,
      },
    });

    expect(response.statusCode).toBe(409);
  });

  it('rejects manual allocation without the dedicated permission', async () => {
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: noManualUser, password: 'Phase5Password123!' },
    });
    expect(login.statusCode).toBe(200);
    const limitedToken = JSON.parse(login.body).token;
    const response = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: { authorization: `Bearer ${limitedToken}` },
      payload: {
        serviceAccountId,
        amountCentavos: 50000,
        paymentMethod: 'CASH',
        manualAllocations: [{ invoiceId: '00000000-0000-4000-8000-000000000001', allocatedCentavos: 10000 }],
      },
    });
    expect(response.statusCode).toBe(403);
  });

  it('allocates a cash payment and preserves overpayment as subscriber credit', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        serviceAccountId,
        amountCentavos: 150000,
        paymentMethod: 'CASH',
        paymentDate: '2026-10-11',
        remittanceId,
      },
    });

    expect(response.statusCode).toBe(201);
    const payment = JSON.parse(response.body).data;
    cashPaymentId = payment.id;
    expect(payment.orNumber).toMatch(/^RCPT-\d{6}$/);
    expect(payment.advanceCentavos).toBe(25000);
    expect(payment.remittanceId).toBe(remittanceId);

    const route = await app.inject({
      method: 'GET',
      url: `/collections/batches/${remittanceId}/route`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(JSON.parse(route.body).data.collectedCentavos).toBe('150000');

    const credit = (await db.select().from(advanceBalance).where(eq(advanceBalance.serviceAccountId, serviceAccountId)).limit(1))[0];
    expect(credit?.balanceCentavos).toBe(25000);

    const reversal = await app.inject({
      method: 'POST',
      url: `/payments/${cashPaymentId}/reverse`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: 'Test cash reversal' },
    });
    expect(reversal.statusCode).toBe(200);
    const updatedCredit = (await db.select().from(advanceBalance).where(eq(advanceBalance.serviceAccountId, serviceAccountId)).limit(1))[0];
    expect(updatedCredit?.balanceCentavos).toBe(0);
    const updatedPayment = (await db.select().from(payments).where(eq(payments.id, cashPaymentId)).limit(1))[0];
    expect(updatedPayment?.voidedAt).toBeTruthy();
  });

  it('honors an authorized manual allocation and keeps the remainder as credit', async () => {
    const invoiceList = await app.inject({
      method: 'GET',
      url: `/billing/invoices?page=1&limit=100&serviceAccountId=${serviceAccountId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(invoiceList.statusCode).toBe(200);
    expect(JSON.parse(invoiceList.body).data.every(
      (invoice: { serviceAccountId: string }) => invoice.serviceAccountId === serviceAccountId,
    )).toBe(true);

    const invoice = (await db.select().from(invoices)
      .where(eq(invoices.serviceAccountId, serviceAccountId)).limit(1))[0]!;
    const response = await app.inject({
      method: 'POST',
      url: '/payments',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        serviceAccountId,
        amountCentavos: 50000,
        paymentMethod: 'CASH',
        manualAllocations: [{ invoiceId: invoice.id, allocatedCentavos: 30000 }],
      },
    });

    expect(response.statusCode).toBe(201);
    const payment = JSON.parse(response.body).data;
    expect(payment.advanceCentavos).toBe(20000);
    const updatedInvoice = (await db.select().from(invoices).where(eq(invoices.id, invoice.id)).limit(1))[0];
    expect(updatedInvoice?.paidAmountCentavos).toBe(30000);
    expect(updatedInvoice?.balanceCentavos).toBe(95000);
  });
});