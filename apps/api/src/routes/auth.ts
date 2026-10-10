import { FastifyInstance } from 'fastify';
import { DatabaseInstance, users, sessions, userRoles, roles, rolePermissions, permissions } from '@bcis/database';
import { eq } from 'drizzle-orm';
import { loginRequestSchema, unlockRequestSchema, ERROR_CODES } from '@bcis/shared';
import { verifyPassword } from '../services/password.js';
import { signJwtToken } from '../services/jwt.js';
import { requireAuth } from '../plugins/auth.js';
import { writeAudit } from '../services/audit.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export function registerAuthRoutes(app: FastifyInstance, db: DatabaseInstance) {
  // Login Endpoint
  app.post('/auth/login', async (request, reply) => {
    const parseResult = loginRequestSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Invalid login payload',
          details: parseResult.error.flatten(),
        },
      });
    }

    const { username, password } = parseResult.data;
    const ipAddress = request.ip;
    const userAgent = request.headers['user-agent'] ?? null;

    const userList = await db.select().from(users).where(eq(users.username, username)).limit(1);
    const user = userList[0];

    if (!user) {
      return reply.status(401).send({
        success: false,
        error: {
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Invalid username or password',
        },
      });
    }

    // Check if account is deactivated
    if (!user.isActive) {
      return reply.status(403).send({
        success: false,
        error: {
          code: ERROR_CODES.ACCOUNT_INACTIVE,
          message: 'Account is deactivated. Please contact an administrator.',
        },
      });
    }

    // Check if account is locked out
    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      const remainingMinutes = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
      return reply.status(403).send({
        success: false,
        error: {
          code: ERROR_CODES.ACCOUNT_LOCKED,
          message: `Account is temporarily locked due to failed login attempts. Try again in ${remainingMinutes} minute(s).`,
        },
      });
    }

    // Verify Password
    const passwordValid = await verifyPassword(user.passwordHash, password);

    if (!passwordValid) {
      const newAttempts = user.failedLoginAttempts + 1;
      let lockedUntil: Date | null = null;

      if (newAttempts >= MAX_FAILED_ATTEMPTS) {
        lockedUntil = new Date(now.getTime() + LOCKOUT_MINUTES * 60000);
      }

      await db
        .update(users)
        .set({
          failedLoginAttempts: newAttempts,
          lockedUntil,
          updatedAt: now,
        })
        .where(eq(users.id, user.id));

      await writeAudit(db, {
        actorId: user.id,
        actorUsername: user.username,
        action: 'AUTH_LOGIN_FAILED',
        entity: 'users',
        entityId: user.id,
        reason: `Failed login attempt ${newAttempts}/${MAX_FAILED_ATTEMPTS}`,
        ipAddress,
        userAgent,
      });

      return reply.status(401).send({
        success: false,
        error: {
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Invalid username or password',
        },
      });
    }

    // Password valid -> Reset failed attempts
    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, user.id));

    // Fetch Roles & Permissions
    const userRoleList = await db
      .select({ roleCode: roles.code, roleId: roles.id })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, user.id));

    const roleCodes = userRoleList.map((r) => r.roleCode);
    const roleIds = userRoleList.map((r) => r.roleId);

    let permissionKeys: string[] = [];
    if (roleIds.length > 0) {
      const allPerms = await Promise.all(
        roleIds.map((rId) =>
          db
            .select({ key: permissions.key })
            .from(rolePermissions)
            .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
            .where(eq(rolePermissions.roleId, rId))
        )
      );

      const permSet = new Set<string>();
      allPerms.flat().forEach((p) => permSet.add(p.key));
      permissionKeys = Array.from(permSet);
    }

    // Create session record (8 hour expiry)
    const sessionExpiresAt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const sessionRows = await db
      .insert(sessions)
      .values({
        userId: user.id,
        tokenHash: 'active-session-token',
        expiresAt: sessionExpiresAt,
        ipAddress,
        userAgent,
      })
      .returning();

    const createdSession = sessionRows[0]!;

    // Issue JWT Token
    const token = signJwtToken({
      userId: user.id,
      username: user.username,
      sessionId: createdSession.id,
    });

    await writeAudit(db, {
      actorId: user.id,
      actorUsername: user.username,
      action: 'AUTH_LOGIN_SUCCESS',
      entity: 'sessions',
      entityId: createdSession.id,
      reason: 'User logged in successfully',
      ipAddress,
      userAgent,
    });

    return reply.status(200).send({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        isActive: user.isActive,
        roles: roleCodes,
        permissions: permissionKeys,
      },
    });
  });

  // Logout Endpoint
  app.post('/auth/logout', { preHandler: [requireAuth] }, async (request, reply) => {
    const actor = request.actor!;

    await db
      .update(sessions)
      .set({ isRevoked: true })
      .where(eq(sessions.id, actor.sessionId));

    await writeAudit(db, {
      actorId: actor.id,
      actorUsername: actor.username,
      action: 'AUTH_LOGOUT',
      entity: 'sessions',
      entityId: actor.sessionId,
      reason: 'User logged out',
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'] ?? null,
    });

    return reply.status(200).send({
      success: true,
      message: 'Logged out successfully',
    });
  });

  // Lock Screen Unlock Endpoint
  app.post('/auth/unlock', { preHandler: [requireAuth] }, async (request, reply) => {
    const parseResult = unlockRequestSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Password is required to unlock',
        },
      });
    }

    const actor = request.actor!;
    const userList = await db.select().from(users).where(eq(users.id, actor.id)).limit(1);
    const user = userList[0];

    if (!user || !user.isActive) {
      return reply.status(401).send({
        success: false,
        error: {
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'User account is invalid or inactive',
        },
      });
    }

    const valid = await verifyPassword(user.passwordHash, parseResult.data.password);
    if (!valid) {
      return reply.status(401).send({
        success: false,
        error: {
          code: ERROR_CODES.INVALID_CREDENTIALS,
          message: 'Incorrect password',
        },
      });
    }

    return reply.status(200).send({
      success: true,
      message: 'Screen unlocked successfully',
    });
  });

  // Get Current User Profile
  app.get('/auth/me', { preHandler: [requireAuth] }, async (request, reply) => {
    return reply.status(200).send({
      success: true,
      user: request.actor,
    });
  });
}
