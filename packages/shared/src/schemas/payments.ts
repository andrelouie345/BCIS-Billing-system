import { z } from 'zod';

export const paymentMethodSchema = z.enum([
  'CASH',
  'GCASH',
  'BANK_TRANSFER',
  'CHECK',
  'PAYMAYA',
  'OTHER',
]);

export const createPaymentSchema = z.object({
  serviceAccountId: z.string().uuid(),
  amountCentavos: z.coerce.number().int().positive().refine(Number.isSafeInteger, 'Amount exceeds the supported centavo range.'),
  paymentMethod: paymentMethodSchema.default('CASH'),
  referenceNumber: z.string().max(100).optional().or(z.literal('')),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  collectionAreaId: z.string().uuid().optional(),
  remittanceId: z.string().uuid().optional(),
  manualAllocations: z.array(z.object({
    invoiceId: z.string().uuid(),
    allocatedCentavos: z.coerce.number().int().positive().refine(Number.isSafeInteger),
  })).max(100).optional(),
  notes: z.string().max(500).optional(),
});

export const createGcashProofSchema = z.object({
  serviceAccountId: z.string().uuid(),
  amountCentavos: z.coerce.number().int().positive().refine(Number.isSafeInteger),
  referenceNumber: z.string().trim().min(1).max(100),
});

export const rejectGcashProofSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type CreateGcashProofInput = z.infer<typeof createGcashProofSchema>;
export type RejectGcashProofInput = z.infer<typeof rejectGcashProofSchema>;
export type ReversePaymentInput = z.infer<typeof reversePaymentSchema>;
