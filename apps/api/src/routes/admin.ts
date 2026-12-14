import { FastifyInstance } from 'fastify';
import {
  DatabaseInstance,
  users,
  roles,
  userRoles,
  auditLogs,
  permissions,
  rolePermissions,
  applicationSettings,
} from '@bcis/database';
import { eq, desc, and, gte, lte, ilike, or } from 'drizzle-orm';
import {
  createUserSchema,
  updateUserSchema,
  auditLogQuerySchema,
  paginationQuerySchema,
  ERROR_CODES,
  PERMISSIONS,
  updateSystemSettingsSchema,
} from '@bcis/shared';
import { hashPassword } from '../services/password.js';
import { requirePermission } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

export function registerAdminRoutes(app: FastifyInstance, db: DatabaseInstance) {
  const settingDefaults = {
    grace_period_days: { value: '3', description: 'Days after the due date before an unpaid invoice becomes overdue' },
    suspension_threshold_months: { value: '2', description: 'Months past due before an active service is flagged for suspension review' },
  };

  app.get('/admin/settings', { preHandler: [requirePermission(PERMISSIONS.SETTINGS_VIEW)] }, async (_request, reply) => {
    const rows = await db.select().from(applicationSettings);
    const saved = new Map(rows.map((row) => [row.key, row]));
    const data = Object.entries(settingDefaults).map(([key, fallback]) => {
      const row = saved.get(key);
      return { key, value: row?.value ?? fallback.value, description: row?.description ?? fallback.description };
    });
    return reply.send({ success: true, data });
  });

  app.patch('/admin/settings', { preHandler: [requirePermission(PERMISSIONS.SETTINGS_MANAGE)] }, async (request, reply) => {
    const parsed = updateSystemSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ success: false, error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Invalid system settings payload.',
        details: parsed.error.flatten(),
      } });
    }
    const actor = request.actor!;
    const updates = Object.fromEntries(Object.entries(parsed.data).filter((entry): entry is [string, string] => entry[1] !== undefined));
    const updatedRows = await db.transaction(async (tx) => {
      const oldRows = await tx.select().from(applicationSettings);
      const current = new Map(oldRows.map((row) => [row.key, row.value]));
      const oldValues = Object.fromEntries(Object.entries(settingDefaults)
        .filter(([key]) => Object.hasOwn(updates, key))
        .map(([key, fallback]) => [key, current.get(key) ?? fallback.value]));
      for (const [key, value] of Object.entries(updates)) {
        const description = settingDefaults[key as keyof typeof settingDefaults].description;
        await tx.insert(applicationSettings).values({ key, value, description, updatedBy: actor.username })
          .onConflictDoUpdate({ target: applicationSettings.key, set: { value, description, updatedBy: actor.username, updatedAt: new Date() } });
      }
      await writeAudit(tx, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'SYSTEM_SETTINGS_UPDATED',
        entity: 'application_settings',
        reason: 'Updated application settings',
        oldValues,
        newValues: updates,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });
      return tx.select().from(applicationSettings);
    });
    const saved = new Map(updatedRows.map((row) => [row.key, row]));
    const data = Object.entries(settingDefaults).map(([key, fallback]) => {
      const row = saved.get(key);
      return { key, value: row?.value ?? fallback.value, description: row?.description ?? fallback.description };
    });
    return reply.send({ success: true, data });
  });

  // 1. List Users (permission: user.manage or user.view)
  app.get(
    '/admin/users',
    { preHandler: [requirePermission(PERMISSIONS.USER_VIEW)] },
    async (request, reply) => {
      const query = paginationQuerySchema.parse(request.query);
      const offset = (query.page - 1) * query.limit;

      let whereClause = undefined;
      if (query.search) {
        whereClause = or(
          ilike(users.username, `%${query.search}%`),
          ilike(users.fullName, `%${query.search}%`)
        );
      }

      const userRows = await db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          email: users.email,
          isActive: users.isActive,
          failedLoginAttempts: users.failedLoginAttempts,
          lockedUntil: users.lockedUntil,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(whereClause)
        .limit(query.limit)
        .offset(offset)
        .orderBy(desc(users.createdAt));

      // Fetch assigned roles for each user
      const usersWithRoles = await Promise.all(
        userRows.map(async (u) => {
          const userRoleList = await db
            .select({ code: roles.code, name: roles.name })
            .from(userRoles)
            .innerJoin(roles, eq(userRoles.roleId, roles.id))
            .where(eq(userRoles.userId, u.id));

          return {
            ...u,
            roles: userRoleList,
          };
        })
      );

      return reply.send({
        success: true,
        data: usersWithRoles,
        pagination: {
          page: query.page,
          limit: query.limit,
        },
      });
    }
  );

  // 2. Create User (permission: user.manage)
  app.post(
    '/admin/users',
    { preHandler: [requirePermission(PERMISSIONS.USER_MANAGE)] },
    async (request, reply) => {
      const parseResult = createUserSchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          success: false,
          error: {
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'Invalid user payload',
            details: parseResult.error.flatten(),
          },
        });
      }

      const { username, password, fullName, email, roleCodes } = parseResult.data;
      const actor = request.actor!;

      // Check if username already exists
      const existingUser = await db.select().from(users).where(eq(users.username, username)).limit(1);
      if (existingUser[0]) {
        return reply.status(409).send({
          success: false,
          error: {
            code: ERROR_CODES.CONFLICT,
            message: `Username '${username}' is already taken.`,
          },
        });
      }

      const passwordHash = await hashPassword(password);

      // Perform user creation and role assignments in a single transaction
      const newUser = await db.transaction(async (tx) => {
        const createdUserRows = await tx
          .insert(users)
          .values({
            username,
            passwordHash,
            fullName,
            email: email || null,
            isActive: true,
          })
          .returning();

        const createdUser = createdUserRows[0]!;

        // Assign roles
        for (const code of roleCodes) {
          const roleRows = await tx.select().from(roles).where(eq(roles.code, code)).limit(1);
          const role = roleRows[0];
          if (role) {
            await tx.insert(userRoles).values({
              userId: createdUser.id,
              roleId: role.id,
              assignedBy: actor.username,
            });
          }
        }

        // Audit Log
        await writeAudit(tx, {
          actorId: actor.id,
          actorUsername: actor.username,
          action: 'USER_CREATED',
          entity: 'users',
          entityId: createdUser.id,
          reason: `Created user ${username} with roles: ${roleCodes.join(', ')}`,
          newValues: { username, fullName, email, roleCodes },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });

        return createdUser;
      });

      return reply.status(201).send({
        success: true,
        data: {
          id: newUser.id,
          username: newUser.username,
          fullName: newUser.fullName,
          email: newUser.email,
          isActive: newUser.isActive,
        },
      });
    }
  );

  // 3. Update User (permission: user.manage)
  app.put(
    '/admin/users/:id',
    { preHandler: [requirePermission(PERMISSIONS.USER_MANAGE)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parseResult = updateUserSchema.safeParse(request.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          success: false,
          error: {
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'Invalid update payload',
            details: parseResult.error.flatten(),
          },
        });
      }

      const actor = request.actor!;
      const userList = await db.select().from(users).where(eq(users.id, id)).limit(1);
      const existingUser = userList[0];

      if (!existingUser) {
        return reply.status(404).send({
          success: false,
          error: {
            code: ERROR_CODES.NOT_FOUND,
            message: 'User not found',
          },
        });
      }

      const updateData = parseResult.data;

      await db.transaction(async (tx) => {
        const setValues: Partial<typeof users.$inferInsert> = {
          updatedAt: new Date(),
        };

        if (updateData.fullName !== undefined) setValues.fullName = updateData.fullName;
        if (updateData.email !== undefined) setValues.email = updateData.email || null;
        if (updateData.isActive !== undefined) setValues.isActive = updateData.isActive;
        if (updateData.password) {
          setValues.passwordHash = await hashPassword(updateData.password);
        }

        await tx.update(users).set(setValues).where(eq(users.id, id));

        // Update roles if provided
        if (updateData.roleCodes) {
          await tx.delete(userRoles).where(eq(userRoles.userId, id));
          for (const code of updateData.roleCodes) {
            const roleRows = await tx.select().from(roles).where(eq(roles.code, code)).limit(1);
            const role = roleRows[0];
            if (role) {
              await tx.insert(userRoles).values({
                userId: id,
                roleId: role.id,
                assignedBy: actor.username,
              });
            }
          }
        }

        await writeAudit(tx, {
          actorId: actor.id,
          actorUsername: actor.username,
          action: 'USER_UPDATED',
          entity: 'users',
          entityId: id,
          reason: `Updated user ${existingUser.username}`,
          oldValues: {
            fullName: existingUser.fullName,
            email: existingUser.email,
            isActive: existingUser.isActive,
          },
          newValues: updateData,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? null,
        });
      });

      return reply.send({
        success: true,
        message: 'User updated successfully',
      });
    }
  );

  // 4. Reset User Lockout (permission: user.manage)
  app.post(
    '/admin/users/:id/reset-lockout',
    { preHandler: [requirePermission(PERMISSIONS.USER_MANAGE)] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const actor = request.actor!;

      const userList = await db.select().from(users).where(eq(users.id, id)).limit(1);
      const existingUser = userList[0];

      if (!existingUser) {
        return reply.status(404).send({
          success: false,
          error: {
            code: ERROR_CODES.NOT_FOUND,
            message: 'User not found',
          },
        });
      }

      await db
        .update(users)
        .set({
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));

      await writeAudit(db, {
        actorId: actor.id,
        actorUsername: actor.username,
        action: 'USER_LOCKOUT_RESET',
        entity: 'users',
        entityId: id,
        reason: `Admin reset lockout for ${existingUser.username}`,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'] ?? null,
      });

      return reply.send({
        success: true,
        message: `Lockout reset successfully for ${existingUser.username}`,
      });
    }
  );

  // 5. List All Roles and Permissions (permission: user.view or user.manage)
  app.get(
    '/admin/roles',
    { preHandler: [requirePermission(PERMISSIONS.USER_VIEW)] },
    async (_request, reply) => {
      const roleList = await db.select().from(roles).orderBy(roles.name);

      const rolesWithPerms = await Promise.all(
        roleList.map(async (r) => {
          const permList = await db
            .select({
              key: permissions.key,
              name: permissions.name,
              module: permissions.module,
            })
            .from(rolePermissions)
            .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
            .where(eq(rolePermissions.roleId, r.id));

          return {
            ...r,
            permissions: permList,
          };
        })
      );

      return reply.send({
        success: true,
        data: rolesWithPerms,
      });
    }
  );

  // 6. Query Audit Logs (permission: audit.view)
  app.get(
    '/admin/audit-logs',
    { preHandler: [requirePermission(PERMISSIONS.AUDIT_VIEW)] },
    async (request, reply) => {
      const query = auditLogQuerySchema.parse(request.query);
      const offset = (query.page - 1) * query.limit;

      const conditions = [];

      if (query.actorUsername) {
        conditions.push(ilike(auditLogs.actorUsername, `%${query.actorUsername}%`));
      }
      if (query.entity) {
        conditions.push(eq(auditLogs.entity, query.entity));
      }
      if (query.action) {
        conditions.push(ilike(auditLogs.action, `%${query.action}%`));
      }
      if (query.startDate) {
        conditions.push(gte(auditLogs.createdAt, new Date(query.startDate)));
      }
      if (query.endDate) {
        conditions.push(lte(auditLogs.createdAt, new Date(query.endDate)));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const logRows = await db
        .select()
        .from(auditLogs)
        .where(whereClause)
        .limit(query.limit)
        .offset(offset)
        .orderBy(desc(auditLogs.createdAt));

      return reply.send({
        success: true,
        data: logRows,
        pagination: {
          page: query.page,
          limit: query.limit,
        },
      });
    }
  );
}
