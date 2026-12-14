import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDbClient } from './client.js';
import * as dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: '../../.env' });
dotenv.config();

const connectionString = process.env.DATABASE_URL || 'postgresql://bcis_user:bcis_password@localhost:5432/bcis_billing';
const currentDirectory = dirname(fileURLToPath(import.meta.url));

async function runMigrations() {
  console.log('Running database migrations...');
  const { db, client } = createDbClient(connectionString);

  try {
    await migrate(db, { migrationsFolder: resolve(currentDirectory, '../migrations') });
    console.log('✅ Migrations completed successfully.');
  } catch (err) {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

runMigrations();
