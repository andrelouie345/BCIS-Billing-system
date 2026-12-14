import { z } from 'zod';

export const updateSystemSettingsSchema = z.object({
  grace_period_days: z.coerce.number().int().min(0).max(30).transform(String).optional(),
  suspension_threshold_months: z.coerce.number().int().min(1).max(24).transform(String).optional(),
}).strict().refine((values) => Object.values(values).some((value) => value !== undefined), {
  message: 'Provide at least one setting to update.',
});
