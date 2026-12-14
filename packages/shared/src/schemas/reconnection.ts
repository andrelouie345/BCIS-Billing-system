import { z } from 'zod';

export const createReconnectionRequestSchema = z.object({
  serviceAccountId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});

export const assignReconnectionTechnicianSchema = z.object({
  technicianId: z.string().uuid(),
});

export const completeReconnectionRequestSchema = z.object({
  completionNotes: z.string().trim().min(3).max(500),
});

export const reconnectionRequestQuerySchema = z.object({
  status: z.enum(['REQUESTED', 'ASSIGNED', 'COMPLETED']).optional(),
});
