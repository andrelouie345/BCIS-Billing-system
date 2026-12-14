import { z } from 'zod';

export const remittanceStatusSchema = z.enum(['OPEN', 'SUBMITTED', 'VERIFIED', 'DISCREPANCY']);

export const createCollectionBatchSchema = z.object({
  collectorId: z.string().uuid(),
  collectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedCentavos: z.coerce.number().int().nonnegative().refine(Number.isSafeInteger).default(0),
  serviceAccountIds: z.array(z.string().uuid()).max(500).default([]).refine((items) => new Set(items).size === items.length),
  notes: z.string().max(500).optional(),
});

export const submitCollectionBatchSchema = z.object({
  actualCentavos: z.coerce.number().int().nonnegative().refine(Number.isSafeInteger),
});

export const closeCollectionBatchSchema = z.object({
  reason: z.string().trim().min(3).max(250).optional(),
});

export const createCollectionAreaSchema = z.object({
  code: z.string().trim().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(500).optional(),
});

export const assignCollectorSchema = z.object({
  userId: z.string().uuid(),
  collectionAreaId: z.string().uuid(),
});

export const collectionAssignmentIdSchema = z.object({ id: z.string().uuid() });

export type CreateCollectionBatchInput = z.infer<typeof createCollectionBatchSchema>;
