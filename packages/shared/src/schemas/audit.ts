import { z } from 'zod';
import { paginationQuerySchema } from './common.js';

export const auditLogQuerySchema = paginationQuerySchema.extend({
  actorUsername: z.string().optional(),
  entity: z.string().optional(),
  action: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;

export const auditLogEntrySchema = z.object({
  id: z.string().uuid(),
  actorId: z.string().uuid().nullable().optional(),
  actorUsername: z.string(),
  action: z.string(),
  entity: z.string(),
  entityId: z.string().nullable().optional(),
  reason: z.string().nullable().optional(),
  oldValues: z.record(z.any()).nullable().optional(),
  newValues: z.record(z.any()).nullable().optional(),
  ipAddress: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type AuditLogEntry = z.infer<typeof auditLogEntrySchema>;
