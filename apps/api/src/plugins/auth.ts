import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { DatabaseInstance, users, sessions, userRoles, roles, rolePermissions, permissions } from '@bcis/database';
import { eq, and, gt } from 'drizzle-orm';
import { verifyJwtToken } from '../services/jwt.js';
import { ERROR_CODES, PermissionKey } from '@bcis/shared';

export interface RequestActor {
  id: string;
  username: string;
  fullName: string;
  email?: string | null;
  roles: string[];
  permissions: string[];
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    actor?: RequestActor;
  }
}

export function setupAuthPlugin(app: FastifyInstance, db: DatabaseInstance) {
  // Global decorator for request.actor
  app.decorateRequest('actor', undefined);

  // Pre-handler hook to authenticate bearer token if present
  app.addHook('preHandler', async (request: FastifyRequest) => {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return;
    }

    const token = authHeader.slice(7).trim();
    const payload = verifyJwtToken(token);
    if (!payload) {
      return;
    }

    // Verify session in DB (ensuring not revoked and not expired)
    const sessionList = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.id, payload.sessionId),
          eq(sessions.isRevoked, false),
          gt(sessions.expiresAt, new Date())
        )
      )
      .limit(1);

    const activeSession = sessionList[0];
    if (!activeSession) {
      return;
    }

    // Fetch user details
    const userList = await db
      .select()
      .from(users)
      .where(and(eq(users.id, payload.userId), eq(users.isActive, true)))
      .limit(1);

    const activeUser = userList[0];
    if (!activeUser) {
      return;
    }

    // Fetch user roles
    const userRoleList = await db
      .select({ roleCode: roles.code, roleId: roles.id })
      .from(userRoles)
      .innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, activeUser.id));

    const roleCodes = userRoleList.map((r) => r.roleCode);
    const roleIds = userRoleList.map((r) => r.roleId);

    // Fetch permissions associated with all user roles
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

    request.actor = {
      id: activeUser.id,
      username: activeUser.username,
      fullName: activeUser.fullName,
      email: activeUser.email,
      roles: roleCodes,
      permissions: permissionKeys,
      sessionId: activeSession.id,
    };
  });
}

/**
 * PreHandler requiring an active authenticated session.
 */
export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  if (!request.actor) {
    return reply.status(401).send({
      success: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Authentication required. Please log in.',
      },
    });
  }
}

/**
 * PreHandler factory requiring a specific granular permission.
 * Strictly enforces authorization on the server side.
 */
export function requirePermission(requiredPermission: PermissionKey) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.actor) {
      return reply.status(401).send({
        success: false,
        error: {
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Authentication required.',
        },
      });
    }

    const hasPermission =
      request.actor.roles.includes('SUPER_ADMIN') ||
      request.actor.permissions.includes(requiredPermission);

    if (!hasPermission) {
      return reply.status(403).send({
        success: false,
        error: {
          code: ERROR_CODES.FORBIDDEN,
          message: `Forbidden: Access requires '${requiredPermission}' permission.`,
        },
      });
    }
  };
}
