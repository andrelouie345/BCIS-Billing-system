import { DatabaseInstance, auditLogs } from '@bcis/database';

export interface WriteAuditParams {
  actorId?: string | null;
  actorUsername: string;
  action: string;
  entity: string;
  entityId?: string | null;
  reason?: string | null;
  oldValues?: Record<string, any> | null;
  newValues?: Record<string, any> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/**
 * Append-only audit logger usable within any Drizzle transaction or standard query context.
 */
export async function writeAudit(
  db: DatabaseInstance | Parameters<Parameters<DatabaseInstance['transaction']>[0]>[0],
  params: WriteAuditParams
): Promise<void> {
  await db.insert(auditLogs).values({
    actorId: params.actorId ?? null,
    actorUsername: params.actorUsername,
    action: params.action,
    entity: params.entity,
    entityId: params.entityId ?? null,
    reason: params.reason ?? null,
    oldValues: params.oldValues ?? null,
    newValues: params.newValues ?? null,
    ipAddress: params.ipAddress ?? null,
    userAgent: params.userAgent ?? null,
  });
}
