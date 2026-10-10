import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config({ path: '../../.env' });
dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().default('postgresql://bcis_user:bcis_password@localhost:5432/bcis_billing'),
  JWT_SECRET: z.string().min(16).default('development-secret-key-replace-in-production-min16'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173,app://-'),
});

export const env = envSchema.parse(process.env);
export type Env = z.infer<typeof envSchema>;
