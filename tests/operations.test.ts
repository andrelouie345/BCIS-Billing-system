import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { buildApp } from '../apps/api/src/app.js';
import { applicationSettings, permissions, roles, rolePermissions, userRoles, users } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { PERMISSIONS, SYSTEM_ROLES } from '@bcis/shared';

describe('Service operations', () => {
  const { app, db, client } = buildApp();
  const username = `operations_${Date.now()}`;
  let adminToken = '';
  let technicianToken = '';
  let originalSettings = new Map<string, string>();

  beforeAll(async () => {
    const existingSettings = await db.select({ key: applicationSettings.key, value: applicationSettings.value }).from(applicationSettings);
    originalSettings = new Map(existingSettings.map((setting) => [setting.key, setting.value]));
    await db.insert(roles).values({ code: SYSTEM_ROLES.SUPER_ADMIN, name: SYSTEM_ROLES.SUPER_ADMIN, isSystem: true }).onConflictDoNothing();
    const passwordHash = await hashPasswordHelper('OperationsTest123!');
    const user = (await db.insert(users).values({ username, fullName: 'Operations Test Admin', email: `${username}@test.local`, passwordHash, isActive: true }).returning())[0]!;
    const role = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
    await db.insert(userRoles).values({ userId: user.id, roleId: role.id });
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { username, password: 'OperationsTest123!' } });
    expect(login.statusCode).toBe(200);
    adminToken = JSON.parse(login.body).token;

    await db.insert(roles).values({ code: SYSTEM_ROLES.TECHNICIAN, name: SYSTEM_ROLES.TECHNICIAN, isSystem: true }).onConflictDoNothing();
    const technician = (await db.insert(users).values({
      username: `${username}_tech`, fullName: 'Reconnection Technician', email: `${username}_tech@test.local`,
      passwordHash, isActive: true,
    }).returning())[0]!;
    const technicianRole = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.TECHNICIAN)).limit(1))[0]!;
    const reconnectPermission = (await db.insert(permissions).values({
      key: PERMISSIONS.SERVICE_RECONNECT, name: 'Reconnect Service', module: 'operations', description: 'Complete reconnections',
    }).onConflictDoNothing().returning())[0] ?? (await db.select().from(permissions).where(eq(permissions.key, PERMISSIONS.SERVICE_RECONNECT)).limit(1))[0]!;
    await db.insert(rolePermissions).values({ roleId: technicianRole.id, permissionId: reconnectPermission.id }).onConflictDoNothing();
    await db.insert(userRoles).values({ userId: technician.id, roleId: technicianRole.id });
    const technicianLogin = await app.inject({ method: 'POST', url: '/auth/login', payload: { username: `${username}_tech`, password: 'OperationsTest123!' } });
    expect(technicianLogin.statusCode).toBe(200);
    technicianToken = JSON.parse(technicianLogin.body).token;
  });

  afterAll(async () => {
    for (const key of ['grace_period_days', 'suspension_threshold_months']) {
      const value = originalSettings.get(key);
      if (value === undefined) await db.delete(applicationSettings).where(eq(applicationSettings.key, key));
      else await db.update(applicationSettings).set({ value }).where(eq(applicationSettings.key, key));
    }
    await app.close();
    await client.end();
  });

  it('requires authentication to view the suspension queue', async () => {
    const response = await app.inject({ method: 'GET', url: '/operations/suspension-candidates' });
    expect(response.statusCode).toBe(401);
  });

  it('returns the configured threshold and a candidate list', async () => {
    await db.insert(applicationSettings).values({ key: 'suspension_threshold_months', value: '2', description: 'Test threshold' })
      .onConflictDoUpdate({ target: applicationSettings.key, set: { value: '2' } });
    const response = await app.inject({ method: 'GET', url: '/operations/suspension-candidates', headers: { authorization: `Bearer ${adminToken}` } });
    expect(response.statusCode).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.success).toBe(true);
    expect(body.thresholdMonths).toBe(2);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('allows an authorized admin to update the suspension threshold through the audited API', async () => {
    const response = await app.inject({
      method: 'PATCH',
      url: '/admin/settings',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { grace_period_days: 5, suspension_threshold_months: 3 },
    });
    expect(response.statusCode).toBe(200);
    const settings = JSON.parse(response.body).data as Array<{ key: string; value: string }>;
    expect(settings.find((setting) => setting.key === 'suspension_threshold_months')?.value).toBe('3');
    expect(settings.find((setting) => setting.key === 'grace_period_days')?.value).toBe('5');
  });

  it('requires payment, assignment, and technician completion before restoring service', async () => {
    const planCode = `RECON-${Date.now()}`;
    const plan = await app.inject({
      method: 'POST', url: '/plans', headers: { authorization: `Bearer ${adminToken}` },
      payload: { code: planCode, name: 'Reconnection Test Plan', serviceType: 'INTERNET', monthlyRateCentavos: 25000, installationFeeCentavos: 0 },
    });
    expect(plan.statusCode).toBe(201);
    const subscriberResponse = await app.inject({
      method: 'POST', url: '/subscribers', headers: { authorization: `Bearer ${adminToken}` },
      payload: { firstName: 'Recon', lastName: 'Test', serviceAccounts: [{ planCode, billingStartDate: '2026-01-01', status: 'ACTIVE' }] },
    });
    expect(subscriberResponse.statusCode).toBe(201);
    const serviceAccountId = JSON.parse(subscriberResponse.body).data.serviceAccounts[0].id as string;
    const billing = await app.inject({
      method: 'POST', url: '/billing/generate', headers: { authorization: `Bearer ${adminToken}` },
      payload: { billingPeriod: '2026-01', dueDay: 15 },
    });
    expect(billing.statusCode).toBe(201);
    const invoiceList = await app.inject({
      method: 'GET', url: `/billing/invoices?page=1&limit=100&serviceAccountId=${serviceAccountId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(JSON.parse(invoiceList.body).data[0]?.status).toBe('OVERDUE');

    const suspended = await app.inject({
      method: 'POST', url: '/operations/suspend', headers: { authorization: `Bearer ${adminToken}` },
      payload: { serviceAccountId, reason: 'Test suspension' },
    });
    expect(suspended.statusCode).toBe(200);
    const beforePayment = await app.inject({
      method: 'POST', url: '/operations/reconnection-requests', headers: { authorization: `Bearer ${adminToken}` },
      payload: { serviceAccountId, reason: 'Customer requests restored service' },
    });
    expect(beforePayment.statusCode).toBe(409);

    const payment = await app.inject({
      method: 'POST', url: '/payments', headers: { authorization: `Bearer ${adminToken}` },
      payload: { serviceAccountId, amountCentavos: 25000, paymentMethod: 'CASH' },
    });
    expect(payment.statusCode, payment.body).toBe(201);
    const paidInvoiceList = await app.inject({
      method: 'GET', url: `/billing/invoices?page=1&limit=100&serviceAccountId=${serviceAccountId}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(JSON.parse(paidInvoiceList.body).data[0]?.status).toBe('PAID');

    const request = await app.inject({
      method: 'POST', url: '/operations/reconnection-requests', headers: { authorization: `Bearer ${adminToken}` },
      payload: { serviceAccountId, reason: 'Customer requests restored service' },
    });
    expect(request.statusCode).toBe(201);
    const requestId = JSON.parse(request.body).data.id as string;
    const technician = (await db.select({ id: users.id }).from(users).where(eq(users.username, `${username}_tech`)).limit(1))[0]!;
    const assignment = await app.inject({
      method: 'POST', url: `/operations/reconnection-requests/${requestId}/assign`, headers: { authorization: `Bearer ${adminToken}` },
      payload: { technicianId: technician.id },
    });
    expect(assignment.statusCode).toBe(200);
    const completion = await app.inject({
      method: 'POST', url: `/operations/reconnection-requests/${requestId}/complete`, headers: { authorization: `Bearer ${technicianToken}` },
      payload: { completionNotes: 'Line and modem checked; service restored.' },
    });
    expect(completion.statusCode).toBe(200);
    expect(JSON.parse(completion.body).data.serviceAccount.status).toBe('ACTIVE');
    const stillDirect = await app.inject({
      method: 'POST', url: '/operations/reconnect', headers: { authorization: `Bearer ${adminToken}` },
      payload: { serviceAccountId, reason: 'Should no longer bypass the workflow' },
    });
    expect(stillDirect.statusCode).toBe(404);
  });
});
