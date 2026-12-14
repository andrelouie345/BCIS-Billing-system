import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../apps/api/src/app.js';
import { roles, userRoles, users } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { SYSTEM_ROLES } from '@bcis/shared';

describe('Phase 6 - Collection remittances', () => {
  const { app, db, client } = buildApp();
  const username = `phase6_${Date.now()}`;
  let adminToken = '';
  let collectorId = '';

  beforeAll(async () => {
    await db.insert(roles).values({
      code: SYSTEM_ROLES.SUPER_ADMIN,
      name: SYSTEM_ROLES.SUPER_ADMIN,
      isSystem: true,
    }).onConflictDoNothing();

    const passwordHash = await hashPasswordHelper('Phase6Password123!');
    const userRows = await db.insert(users).values({
      username,
      fullName: 'Phase 6 Test Admin',
      email: `${username}@test.local`,
      passwordHash,
      isActive: true,
    }).returning();
    const user = userRows[0]!;
    collectorId = user.id;
    const role = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
    await db.insert(userRoles).values({ userId: user.id, roleId: role.id });

    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username, password: 'Phase6Password123!' },
    });
    expect(login.statusCode).toBe(200);
    adminToken = JSON.parse(login.body).token;
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('records a shortage through the batch lifecycle and never closes it as balanced', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/collections/batches',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        collectorId,
        collectionDate: '2026-10-11',
        expectedCentavos: 200000,
      },
    });

    expect(response.statusCode).toBe(201);
    const batch = JSON.parse(response.body).data;
    expect(batch.remittanceNumber).toMatch(/^BATCH-2026-\d{4}$/);
    expect(batch.status).toBe('OPEN');
    expect(batch.actualCentavos).toBeNull();

    const dispatch = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/dispatch`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(dispatch.statusCode).toBe(200);
    expect(JSON.parse(dispatch.body).data.status).toBe('IN_PROGRESS');

    const submission = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/submit`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { actualCentavos: 190000 },
    });
    expect(submission.statusCode).toBe(200);
    expect(JSON.parse(submission.body).data.status).toBe('SUBMITTED');
    expect(JSON.parse(submission.body).data.shortCentavos).toBe(10000);
    expect(batch.overCentavos).toBe(0);

    const remit = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/remit`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(remit.statusCode).toBe(200);
    expect(JSON.parse(remit.body).data.status).toBe('REMITTED');

    const reconcile = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/reconcile`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(reconcile.statusCode).toBe(200);
    expect(JSON.parse(reconcile.body).data.status).toBe('RECONCILED');

    const closeWithoutReason = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/close`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(closeWithoutReason.statusCode).toBe(400);

    const close = await app.inject({
      method: 'POST',
      url: `/collections/batches/${batch.id}/close`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { reason: 'Shortage recorded and manager reviewed' },
    });
    expect(close.statusCode).toBe(200);
    expect(JSON.parse(close.body).data.status).toBe('CLOSED');
    expect(JSON.parse(close.body).data.shortCentavos).toBe(10000);

    const listResponse = await app.inject({
      method: 'GET',
      url: '/collections/batches?page=1&limit=100',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listResponse.statusCode).toBe(200);
    const listedBatch = JSON.parse(listResponse.body).data.find(
      (item: { batch: { id: string } }) => item.batch.id === batch.id,
    );
    expect(listedBatch.collectorName).toBe('Phase 6 Test Admin');
    expect(listedBatch.batch.status).toBe('CLOSED');
  });
});