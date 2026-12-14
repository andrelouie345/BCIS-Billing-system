import { z } from 'zod';

export const invoiceStatusSchema = z.enum([
  'DRAFT',
  'UNPAID',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'VOID',
  'CREDITED',
]);

export const billingGenerationSchema = z.object({
  billingPeriod: z.string().regex(/^\d{4}-\d{2}$/),
  dueDay: z.number().int().min(1).max(31).default(15),
  includeSuspended: z.boolean().default(false),
});

export const ledgerEntrySchema = z.object({
  debitCentavos: z.bigint().default(0n),
  creditCentavos: z.bigint().default(0n),
  reference: z.string().min(1),
  description: z.string().min(1),
});

export type InvoiceStatusValue = z.infer<typeof invoiceStatusSchema>;
export type BillingGenerationInput = z.infer<typeof billingGenerationSchema>;
export type LedgerEntryInput = z.infer<typeof ledgerEntrySchema>;
