import { z } from 'zod';

export const subscriberStatusSchema = z.enum(['ACTIVE', 'INACTIVE', 'TERMINATED', 'ARCHIVED']);
export const serviceAccountStatusSchema = z.enum([
  'PENDING_INSTALLATION',
  'ACTIVE',
  'SUSPENDED',
  'DISCONNECTED',
  'TERMINATED',
]);

export const serviceTypeSchema = z.enum(['INTERNET', 'CABLE', 'COMBO']);

export const createPlanSchema = z.object({
  code: z.string().min(3).max(30),
  name: z.string().min(1).max(150),
  serviceType: serviceTypeSchema,
  monthlyRateCentavos: z.number().int().nonnegative(),
  installationFeeCentavos: z.number().int().nonnegative().default(0),
  description: z.string().max(500).optional(),
  isActive: z.boolean().default(true),
  speedMbps: z.number().int().positive().optional(),
  channelCount: z.number().int().positive().optional(),
});

export const createServiceAccountSchema = z.object({
  planCode: z.string().min(1),
  billingDueDay: z.number().int().min(1).max(31).default(15),
  billingStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  serviceStreet: z.string().optional(),
  serviceBarangay: z.string().optional(),
  serviceMunicipality: z.string().optional(),
  activationRateCentavos: z.number().int().nonnegative().default(0),
  status: serviceAccountStatusSchema.default('PENDING_INSTALLATION'),
  notes: z.string().optional(),
});

export const createSubscriberSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  middleName: z.string().max(100).optional(),
  primaryPhone: z.string().max(20).optional(),
  secondaryPhone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('')),
  street: z.string().optional(),
  barangay: z.string().max(150).optional(),
  municipality: z.string().max(150).optional(),
  province: z.string().max(100).optional(),
  collectionAreaId: z.string().uuid().optional(),
  status: subscriberStatusSchema.default('ACTIVE'),
  notes: z.string().optional(),
  serviceAccounts: z.array(createServiceAccountSchema).default([]),
});

export const listSubscribersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type CreateServiceAccountInput = z.infer<typeof createServiceAccountSchema>;
export type CreateSubscriberInput = z.infer<typeof createSubscriberSchema>;
export type ListSubscribersQuery = z.infer<typeof listSubscribersQuerySchema>;
