import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../apps/api/src/app.js';
import { numberCounters, roles, permissions, userRoles, users } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { SYSTEM_ROLES, PERMISSIONS } from '@bcis/shared';
import { eq } from 'drizzle-orm';

describe('Phase 3 — Plans, Subscribers and Service Accounts', () => {
  const { app, db, client } = buildApp();
  let adminToken = '';
  const planCode = `INT-${Date.now()}`;

  beforeAll(async () => {
    for (const key of Object.values(PERMISSIONS)) {
      await db.insert(permissions).values({
        key,
        name: key,
        module: key.split('.')[0] ?? 'general',
        description: `Permission ${key}`,
      }).onConflictDoNothing();
    }

    for (const role of Object.values(SYSTEM_ROLES)) {
      await db.insert(roles).values({
        code: role,
        name: role,
        description: role,
        isSystem: true,
      }).onConflictDoNothing();
    }

    const passwordHash = await hashPasswordHelper('Phase3Password123!');
    const insertedUser = await db.insert(users).values({
      username: 'phase3_admin',
      fullName: 'Phase 3 Admin',
      email: 'phase3-admin@test.local',
      passwordHash,
      isActive: true,
    }).onConflictDoNothing().returning();

    const user = insertedUser[0] ?? (await db.select().from(users).where(eq(users.username, 'phase3_admin')).limit(1))[0]!;
    const role = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
    await db.insert(userRoles).values({ userId: user.id, roleId: role.id }).onConflictDoNothing();

    const loginRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { username: 'phase3_admin', password: 'Phase3Password123!' },
    });

    const body = JSON.parse(loginRes.body);
    adminToken = body.token;
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('creates a service plan with validation and permissions', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/plans',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: planCode,
        name: '100 Mbps Fiber',
        serviceType: 'INTERNET',
        monthlyRateCentavos: 150000,
        installationFeeCentavos: 50000,
        speedMbps: 100,
        description: 'High-speed internet plan',
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.data.code).toBe(planCode);
    expect(body.data.monthlyRateCentavos).toBe(150000);
  });

  it('creates a subscriber and service account with the default billing rules', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/subscribers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        firstName: 'Maria',
        lastName: 'Dela Cruz',
        primaryPhone: '09171234567',
        street: 'Purok 2',
        barangay: 'Imbayao',
        municipality: 'Malaybalay City',
        province: 'Bukidnon',
        status: 'ACTIVE',
        serviceAccounts: [
          {
            planCode,
            billingDueDay: 15,
            billingStartDate: '2026-01-01',
            serviceStreet: 'Purok 2',
            serviceBarangay: 'Imbayao',
            serviceMunicipality: 'Malaybalay City',
            activationRateCentavos: 50000,
            status: 'ACTIVE',
          },
        ],
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.data.subscriber.firstName).toBe('Maria');
    expect(body.data.subscriber.accountNumber).toMatch(/^SUB-\d{6}$/);
    expect(body.data.serviceAccounts).toHaveLength(1);
    expect(body.data.serviceAccounts[0].status).toBe('ACTIVE');
    expect(body.data.serviceAccounts[0].accountNumber).toMatch(/^SRV-\d{6}$/);
    const subscriberCounter = (await db.select().from(numberCounters).where(eq(numberCounters.seriesName, 'subscriber')).limit(1))[0];
    const serviceCounter = (await db.select().from(numberCounters).where(eq(numberCounters.seriesName, 'service_account')).limit(1))[0];
    expect(subscriberCounter?.currentValue).toBeGreaterThan(0n);
    expect(serviceCounter?.currentValue).toBeGreaterThan(0n);

    const listRes = await app.inject({
      method: 'GET',
      url: '/subscribers?limit=10',
      headers: { authorization: `Bearer ${adminToken}` },
    });

    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body);
    expect(listBody.data.some((subscriber: { accountNumber: string }) =>
      subscriber.accountNumber === body.data.subscriber.accountNumber
    )).toBe(true);
  });
});
