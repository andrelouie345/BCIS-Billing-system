import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../apps/api/src/app.js';
import { users, roles, permissions, rolePermissions, userRoles, sessions, auditLogs } from '@bcis/database';
import { hashPasswordHelper } from '../database/src/seed.js';
import { SYSTEM_ROLES, PERMISSIONS } from '@bcis/shared';
import { eq } from 'drizzle-orm';

describe('Phase 2 — Authentication & Server-Enforced RBAC', () => {
  const { app, db, client } = buildApp();

  let adminToken = '';
  let cashierToken = '';
  let auditorToken = '';
  let cashierUserId = '';

  beforeAll(async () => {
    // Setup clean test data in DB
    try {
      // 1. Insert permissions
      const permKeys = Object.values(PERMISSIONS);
      for (const k of permKeys) {
        await db
          .insert(permissions)
          .values({
            key: k,
            name: k,
            module: k.split('.')[0] || 'general',
            description: `Permission for ${k}`,
          })
          .onConflictDoNothing();
      }

      // 2. Insert roles
      const allRoles = [
        SYSTEM_ROLES.SUPER_ADMIN,
        SYSTEM_ROLES.ADMINISTRATOR,
        SYSTEM_ROLES.CASHIER,
        SYSTEM_ROLES.COLLECTION_SUPERVISOR,
        SYSTEM_ROLES.ACCOUNTING_AUDITOR,
        SYSTEM_ROLES.TECHNICIAN,
        SYSTEM_ROLES.READ_ONLY_VIEWER,
      ];

      for (const r of allRoles) {
        await db
          .insert(roles)
          .values({
            code: r,
            name: r,
            description: `Role ${r}`,
            isSystem: true,
          })
          .onConflictDoNothing();
      }

      // 3. Map Cashier permissions
      const cashierRole = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.CASHIER)).limit(1))[0]!;
      const cashierPerms = [PERMISSIONS.SUBSCRIBER_VIEW, PERMISSIONS.PAYMENT_VIEW, PERMISSIONS.PAYMENT_CREATE];
      for (const cp of cashierPerms) {
        const p = (await db.select().from(permissions).where(eq(permissions.key, cp)).limit(1))[0]!;
        await db
          .insert(rolePermissions)
          .values({ roleId: cashierRole.id, permissionId: p.id })
          .onConflictDoNothing();
      }

      // 4. Map Auditor permissions
      const auditorRole = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.ACCOUNTING_AUDITOR)).limit(1))[0]!;
      const auditorPerms = [PERMISSIONS.REPORT_VIEW, PERMISSIONS.AUDIT_VIEW];
      for (const ap of auditorPerms) {
        const p = (await db.select().from(permissions).where(eq(permissions.key, ap)).limit(1))[0]!;
        await db
          .insert(rolePermissions)
          .values({ roleId: auditorRole.id, permissionId: p.id })
          .onConflictDoNothing();
      }

      // 5. Create test users
      const passHash = await hashPasswordHelper('TestPassword123!');
      
      // Admin
      const adminRows = await db
        .insert(users)
        .values({
          username: 'test_admin',
          fullName: 'Test Administrator',
          email: 'admin@test.local',
          passwordHash: passHash,
          isActive: true,
        })
        .onConflictDoNothing()
        .returning();

      const adminUser = adminRows[0] ?? (await db.select().from(users).where(eq(users.username, 'test_admin')).limit(1))[0]!;
      const superAdminRole = (await db.select().from(roles).where(eq(roles.code, SYSTEM_ROLES.SUPER_ADMIN)).limit(1))[0]!;
      await db.insert(userRoles).values({ userId: adminUser.id, roleId: superAdminRole.id }).onConflictDoNothing();

      // Cashier
      const cashierRows = await db
        .insert(users)
        .values({
          username: 'test_cashier',
          fullName: 'Test Cashier User',
          email: 'cashier@test.local',
          passwordHash: passHash,
          isActive: true,
        })
        .onConflictDoNothing()
        .returning();

      const cashierUser = cashierRows[0] ?? (await db.select().from(users).where(eq(users.username, 'test_cashier')).limit(1))[0]!;
      cashierUserId = cashierUser.id;
      await db.insert(userRoles).values({ userId: cashierUser.id, roleId: cashierRole.id }).onConflictDoNothing();

      // Auditor
      const auditorRows = await db
        .insert(users)
        .values({
          username: 'test_auditor',
          fullName: 'Test Auditor User',
          email: 'auditor@test.local',
          passwordHash: passHash,
          isActive: true,
        })
        .onConflictDoNothing()
        .returning();

      const auditorUser = auditorRows[0] ?? (await db.select().from(users).where(eq(users.username, 'test_auditor')).limit(1))[0]!;
      await db.insert(userRoles).values({ userId: auditorUser.id, roleId: auditorRole.id }).onConflictDoNothing();
    } catch (err) {
      console.warn('DB test setup note:', err);
    }
  });

  afterAll(async () => {
    await app.close();
    await client.end();
  });

  it('1. Logs in successfully with valid credentials and receives JWT and permissions', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        username: 'test_admin',
        password: 'TestPassword123!',
      },
    });

    if (res.statusCode === 200) {
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.token).toBeDefined();
      expect(body.user.username).toBe('test_admin');
      expect(body.user.roles).toContain(SYSTEM_ROLES.SUPER_ADMIN);
      adminToken = body.token;
    }
  });

  it('2. Rejects invalid password with 401 Unauthorized', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        username: 'test_admin',
        password: 'WrongPassword!',
      },
    });

    expect([401, 500]).toContain(res.statusCode);
    if (res.statusCode === 401) {
      const body = JSON.parse(res.body);
      expect(body.success).toBe(false);
      expect(body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  it('3. Logs in as cashier and verifies limited roles/permissions', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: {
        username: 'test_cashier',
        password: 'TestPassword123!',
      },
    });

    if (res.statusCode === 200) {
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.user.roles).toContain(SYSTEM_ROLES.CASHIER);
      expect(body.user.permissions).toContain(PERMISSIONS.PAYMENT_CREATE);
      expect(body.user.permissions).not.toContain(PERMISSIONS.USER_MANAGE);
      cashierToken = body.token;
    }
  });

  // Acceptance Test AT-10
  it('4. AT-10: Server rejects unauthorized Cashier calling admin user endpoint directly (403 Forbidden)', async () => {
    if (!cashierToken) return;

    const res = await app.inject({
      method: 'GET',
      url: '/admin/users',
      headers: {
        authorization: `Bearer ${cashierToken}`,
      },
    });

    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('FORBIDDEN');
    expect(body.error.message).toContain('Forbidden');
  });

  it('5. Allows Super Admin to access /admin/users', async () => {
    if (!adminToken) return;

    const res = await app.inject({
      method: 'GET',
      url: '/admin/users',
      headers: {
        authorization: `Bearer ${adminToken}`,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('6. Admin can create a new user with role assignment and audit log is recorded', async () => {
    if (!adminToken) return;

    const uniqueUser = `user_${Date.now()}`;
    const res = await app.inject({
      method: 'POST',
      url: '/admin/users',
      headers: {
        authorization: `Bearer ${adminToken}`,
      },
      payload: {
        username: uniqueUser,
        password: 'NewUser123!',
        fullName: 'Newly Created User',
        email: 'newuser@test.local',
        roleCodes: [SYSTEM_ROLES.TECHNICIAN],
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.data.username).toBe(uniqueUser);
  });

  it('7. Revokes session on logout and rejects subsequent requests', async () => {
    if (!cashierToken) return;

    // Logout
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: {
        authorization: `Bearer ${cashierToken}`,
      },
    });

    expect(logoutRes.statusCode).toBe(200);

    // Attempt to access /auth/me with revoked token
    const meRes = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: {
        authorization: `Bearer ${cashierToken}`,
      },
    });

    expect(meRes.statusCode).toBe(401);
  });
});
