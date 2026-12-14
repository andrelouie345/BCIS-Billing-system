import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config({ path: '../../.env' });
dotenv.config(); // fallback

export default defineConfig({
  // Point directly at individual schema files; index.ts is the runtime barrel and uses
  // .js extensions (ESM), which drizzle-kit's CJS bundler cannot resolve.
  schema: [
    './src/schema/settings.ts',
    './src/schema/counters.ts',
    './src/schema/auth.ts',
    './src/schema/audit.ts',
    './src/schema/subscribers.ts',
    './src/schema/billing.ts',
  ],
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL || 'postgresql://bcis_user:bcis_password@localhost:5432/bcis_billing',
  },
});
