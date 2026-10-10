import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  timestamp: z.string(),
  version: z.string(),
  database: z.object({
    connected: z.boolean(),
    latencyMs: z.number().optional(),
    error: z.string().optional(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
