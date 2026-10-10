import { createDbClient } from './client.js';
import { applicationSettings, numberCounters } from './schema/index.js';
import * as dotenv from 'dotenv';

dotenv.config({ path: '../../.env' });
dotenv.config();

const connectionString = process.env.DATABASE_URL || 'postgresql://bcis_user:bcis_password@localhost:5432/bcis_billing';

async function seed() {
  console.log('Seeding initial system settings and counters...');
  const { db, client } = createDbClient(connectionString);

  try {
    // Seed initial application settings
    await db
      .insert(applicationSettings)
      .values([
        {
          key: 'company_name',
          value: 'Bukidnon Cable and Internet Services',
          description: 'Official registered company name',
        },
        {
          key: 'grace_period_days',
          value: '3',
          description: 'Grace period in days before an unpaid bill is marked OVERDUE',
        },
        {
          key: 'suspension_threshold_months',
          value: '2',
          description: 'Months unpaid before an account becomes a candidate for suspension',
        },
        {
          key: 'enable_penalties',
          value: 'false',
          description: 'Enable or disable late payment penalties',
        },
      ])
      .onConflictDoNothing();

    // Seed initial number counters
    await db
      .insert(numberCounters)
      .values([
        {
          seriesName: 'invoice',
          prefix: 'INV-2026-',
          currentValue: 0n,
          padding: 6,
          description: 'Sequential invoice counter',
        },
        {
          seriesName: 'receipt',
          prefix: 'RCPT-',
          currentValue: 0n,
          padding: 6,
          description: 'Official collection receipt counter',
        },
        {
          seriesName: 'subscriber',
          prefix: 'SUB-',
          currentValue: 0n,
          padding: 6,
          description: 'Subscriber master account counter',
        },
        {
          seriesName: 'service_account',
          prefix: 'SRV-',
          currentValue: 0n,
          padding: 6,
          description: 'Individual subscription service account counter',
        },
        {
          seriesName: 'batch',
          prefix: 'BATCH-2026-',
          currentValue: 0n,
          padding: 4,
          description: 'Collector field batch counter',
        },
      ])
      .onConflictDoNothing();

    console.log('✅ Seeding completed.');
  } catch (err) {
    console.error('❌ Seeding failed:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

seed();
