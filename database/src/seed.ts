import { createDbClient } from './client.js';
import {
  applicationSettings,
  numberCounters,
  users,
  roles,
  permissions,
  rolePermissions,
  userRoles,
  collectionAreas,
  collectorAssignments,
} from './schema/index.js';
import { PERMISSIONS, SYSTEM_ROLES } from '@bcis/shared';
import * as argon2 from 'argon2';
import * as dotenv from 'dotenv';
import { eq } from 'drizzle-orm';

dotenv.config({ path: '../../.env' });
dotenv.config();

const connectionString =
  process.env.DATABASE_URL || 'postgresql://bcis_user:bcis_password@localhost:5432/bcis_billing';

const adminInitialPassword = process.env.ADMIN_INITIAL_PASSWORD || 'Admin12345!';

export async function hashPasswordHelper(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
  });
}

// Full Permissions catalog with names and modules
const PERMISSION_DEFINITIONS = [
  // Subscriber
  { key: PERMISSIONS.SUBSCRIBER_VIEW, name: 'View Subscribers', module: 'subscribers', desc: 'View subscriber master lists and account details' },
  { key: PERMISSIONS.SUBSCRIBER_MANAGE, name: 'Manage Subscribers', module: 'subscribers', desc: 'Create and edit subscribers, service accounts, and addresses' },
  
  // Plans
  { key: PERMISSIONS.PLAN_VIEW, name: 'View Plans', module: 'plans', desc: 'View subscription plans and pricing' },
  { key: PERMISSIONS.PLAN_MANAGE, name: 'Manage Plans', module: 'plans', desc: 'Create and modify subscription plans and rates' },
  
  // Billing & Invoices
  { key: PERMISSIONS.BILLING_VIEW, name: 'View Billing', module: 'billing', desc: 'View billing runs and summaries' },
  { key: PERMISSIONS.BILLING_GENERATE, name: 'Generate Billing', module: 'billing', desc: 'Trigger monthly billing generation' },
  { key: PERMISSIONS.INVOICE_VIEW, name: 'View Invoices', module: 'invoices', desc: 'View invoices and statements of account' },
  { key: PERMISSIONS.INVOICE_ADJUST, name: 'Adjust Invoices', module: 'invoices', desc: 'Create debit and credit invoice adjustments' },
  { key: PERMISSIONS.INVOICE_VOID, name: 'Void Invoices', module: 'invoices', desc: 'Void issued invoices with recorded reason' },
  
  // Payments
  { key: PERMISSIONS.PAYMENT_VIEW, name: 'View Payments', module: 'payments', desc: 'View collection receipts and payment history' },
  { key: PERMISSIONS.PAYMENT_CREATE, name: 'Receive Payment', module: 'payments', desc: 'Process and post customer payments' },
  { key: PERMISSIONS.PAYMENT_VERIFY, name: 'Verify GCash Proofs', module: 'payments', desc: 'Review and approve/reject GCash and bank transfer proofs' },
  { key: PERMISSIONS.PAYMENT_REVERSE, name: 'Reverse Payments', module: 'payments', desc: 'Reverse posted payments with reason and audit record' },
  { key: PERMISSIONS.PAYMENT_ALLOCATE_MANUAL, name: 'Manual Payment Allocation', module: 'payments', desc: 'Override default oldest-first payment allocation' },
  
  // Field Collections
  { key: PERMISSIONS.COLLECTION_VIEW, name: 'View Collections', module: 'collections', desc: 'View collection batches, areas, and route sheets' },
  { key: PERMISSIONS.COLLECTION_MANAGE, name: 'Manage Collections', module: 'collections', desc: 'Create batches and assign collectors' },
  { key: PERMISSIONS.COLLECTION_RECONCILE, name: 'Reconcile Remittance', module: 'collections', desc: 'Enter remittance and calculate shortages/overages' },
  { key: PERMISSIONS.COLLECTION_CLOSE, name: 'Close Collection Batches', module: 'collections', desc: 'Authorize batch closure' },
  
  // Operations
  { key: PERMISSIONS.SERVICE_SUSPEND, name: 'Suspend Service', module: 'operations', desc: 'Authorize and execute delinquent account suspensions' },
  { key: PERMISSIONS.SERVICE_RECONNECT, name: 'Reconnect Service', module: 'operations', desc: 'Process service reconnection requests' },
  
  // Reports
  { key: PERMISSIONS.REPORT_VIEW, name: 'View Reports', module: 'reports', desc: 'Access financial and operational reports' },
  { key: PERMISSIONS.REPORT_EXPORT, name: 'Export Reports', module: 'reports', desc: 'Export reports to PDF and XLSX' },
  
  // Administration
  { key: PERMISSIONS.AUDIT_VIEW, name: 'View Audit Logs', module: 'admin', desc: 'Read-only access to system audit logs' },
  { key: PERMISSIONS.USER_VIEW, name: 'View Users', module: 'admin', desc: 'View system users and role assignments' },
  { key: PERMISSIONS.USER_MANAGE, name: 'Manage Users', module: 'admin', desc: 'Create and update users and roles' },
  { key: PERMISSIONS.SETTINGS_VIEW, name: 'View Settings', module: 'admin', desc: 'View application configuration parameters' },
  { key: PERMISSIONS.SETTINGS_MANAGE, name: 'Manage Settings', module: 'admin', desc: 'Update system settings and thresholds' },
  { key: PERMISSIONS.BACKUP_CREATE, name: 'Create Backups', module: 'admin', desc: 'Trigger manual database and system backups' },
  { key: PERMISSIONS.BACKUP_RESTORE, name: 'Restore Backups', module: 'admin', desc: 'Execute database restore procedures' },
];

// Role Definitions & Allowed Permission Mappings
const ROLE_DEFINITIONS = [
  {
    code: SYSTEM_ROLES.SUPER_ADMIN,
    name: 'Owner / Super Administrator',
    description: 'Full unconstrained system access, financial controls, and security administration',
    isSystem: true,
    permissions: Object.values(PERMISSIONS), // all permissions
  },
  {
    code: SYSTEM_ROLES.ADMINISTRATOR,
    name: 'Administrator',
    description: 'System administration, user management, and operational oversight',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.SUBSCRIBER_MANAGE,
      PERMISSIONS.PLAN_VIEW,
      PERMISSIONS.PLAN_MANAGE,
      PERMISSIONS.BILLING_VIEW,
      PERMISSIONS.BILLING_GENERATE,
      PERMISSIONS.INVOICE_VIEW,
      PERMISSIONS.INVOICE_ADJUST,
      PERMISSIONS.INVOICE_VOID,
      PERMISSIONS.PAYMENT_VIEW,
      PERMISSIONS.PAYMENT_VERIFY,
      PERMISSIONS.PAYMENT_REVERSE,
      PERMISSIONS.COLLECTION_VIEW,
      PERMISSIONS.COLLECTION_MANAGE,
      PERMISSIONS.COLLECTION_RECONCILE,
      PERMISSIONS.COLLECTION_CLOSE,
      PERMISSIONS.SERVICE_SUSPEND,
      PERMISSIONS.SERVICE_RECONNECT,
      PERMISSIONS.REPORT_VIEW,
      PERMISSIONS.REPORT_EXPORT,
      PERMISSIONS.AUDIT_VIEW,
      PERMISSIONS.USER_VIEW,
      PERMISSIONS.USER_MANAGE,
      PERMISSIONS.SETTINGS_VIEW,
      PERMISSIONS.SETTINGS_MANAGE,
      PERMISSIONS.BACKUP_CREATE,
    ],
  },
  {
    code: SYSTEM_ROLES.CASHIER,
    name: 'Cashier',
    description: 'Over-the-counter payments, customer receipt issuance, and payment ledger lookups',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.INVOICE_VIEW,
      PERMISSIONS.PAYMENT_VIEW,
      PERMISSIONS.PAYMENT_CREATE,
      PERMISSIONS.PAYMENT_VERIFY,
      PERMISSIONS.REPORT_VIEW,
    ],
  },
  {
    code: SYSTEM_ROLES.COLLECTION_SUPERVISOR,
    name: 'Collection Supervisor',
    description: 'Route management, batch dispatch, collector remittance, and field reconciliation',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.INVOICE_VIEW,
      PERMISSIONS.PAYMENT_VIEW,
      PERMISSIONS.PAYMENT_CREATE,
      PERMISSIONS.COLLECTION_VIEW,
      PERMISSIONS.COLLECTION_MANAGE,
      PERMISSIONS.COLLECTION_RECONCILE,
      PERMISSIONS.COLLECTION_CLOSE,
      PERMISSIONS.REPORT_VIEW,
      PERMISSIONS.REPORT_EXPORT,
    ],
  },
  {
    code: SYSTEM_ROLES.ACCOUNTING_AUDITOR,
    name: 'Accounting / Auditor',
    description: 'Read-only financial audits, AR aging reviews, and immutable audit log verification',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.PLAN_VIEW,
      PERMISSIONS.BILLING_VIEW,
      PERMISSIONS.INVOICE_VIEW,
      PERMISSIONS.PAYMENT_VIEW,
      PERMISSIONS.COLLECTION_VIEW,
      PERMISSIONS.REPORT_VIEW,
      PERMISSIONS.REPORT_EXPORT,
      PERMISSIONS.AUDIT_VIEW,
    ],
  },
  {
    code: SYSTEM_ROLES.TECHNICIAN,
    name: 'Technician / Field Ops',
    description: 'Field service orders, disconnection execution, and reconnection verification',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.COLLECTION_VIEW,
      PERMISSIONS.SERVICE_SUSPEND,
      PERMISSIONS.SERVICE_RECONNECT,
    ],
  },
  {
    code: SYSTEM_ROLES.READ_ONLY_VIEWER,
    name: 'Read-only Viewer',
    description: 'Read-only visibility for customer service inquiries',
    isSystem: true,
    permissions: [
      PERMISSIONS.SUBSCRIBER_VIEW,
      PERMISSIONS.PLAN_VIEW,
      PERMISSIONS.INVOICE_VIEW,
      PERMISSIONS.PAYMENT_VIEW,
    ],
  },
];

export async function seedDatabase() {
  console.log('🌱 Starting comprehensive database seed...');
  const { db, client } = createDbClient(connectionString);

  try {
    // 1. Seed Settings
    console.log('-> Seeding application settings...');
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

    // 2. Seed Number Counters
    console.log('-> Seeding sequential number counters...');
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

    // 3. Seed Permissions
    console.log('-> Seeding permission catalog...');
    for (const p of PERMISSION_DEFINITIONS) {
      await db
        .insert(permissions)
        .values({
          key: p.key,
          name: p.name,
          module: p.module,
          description: p.desc,
        })
        .onConflictDoNothing();
    }

    // 4. Seed Roles and Role Permissions
    console.log('-> Seeding system roles and permission matrix...');
    for (const r of ROLE_DEFINITIONS) {
      const insertedRole = await db
        .insert(roles)
        .values({
          code: r.code,
          name: r.name,
          description: r.description,
          isSystem: r.isSystem,
        })
        .onConflictDoNothing()
        .returning();

      const roleRecord =
        insertedRole[0] ??
        (await db.select().from(roles).where(eq(roles.code, r.code)).limit(1))[0];

      if (roleRecord) {
        // Map permissions
        for (const permKey of r.permissions) {
          const permRecord = (
            await db.select().from(permissions).where(eq(permissions.key, permKey)).limit(1)
          )[0];
          if (permRecord) {
            await db
              .insert(rolePermissions)
              .values({
                roleId: roleRecord.id,
                permissionId: permRecord.id,
              })
              .onConflictDoNothing();
          }
        }
      }
    }

    // 5. Seed Synthetic Demo Users
    console.log('-> Seeding synthetic demo users...');
    const demoUsers = [
      {
        username: 'admin',
        fullName: 'Admin User (Owner)',
        email: 'admin@bcis.local',
        password: adminInitialPassword,
        roleCode: SYSTEM_ROLES.SUPER_ADMIN,
      },
      {
        username: 'cashier1',
        fullName: 'Maria Santos (Cashier)',
        email: 'cashier1@bcis.local',
        password: 'Cashier12345!',
        roleCode: SYSTEM_ROLES.CASHIER,
      },
      {
        username: 'supervisor1',
        fullName: 'Roberto Cruz (Collection Supervisor)',
        email: 'supervisor1@bcis.local',
        password: 'Super12345!',
        roleCode: SYSTEM_ROLES.COLLECTION_SUPERVISOR,
      },
      {
        username: 'auditor1',
        fullName: 'Elena Dimagiba (Auditor)',
        email: 'auditor1@bcis.local',
        password: 'Audit12345!',
        roleCode: SYSTEM_ROLES.ACCOUNTING_AUDITOR,
      },
      {
        username: 'tech1',
        fullName: 'Danilo Reyes (Technician)',
        email: 'tech1@bcis.local',
        password: 'Tech12345!',
        roleCode: SYSTEM_ROLES.TECHNICIAN,
      },
      {
        username: 'viewer1',
        fullName: 'Clara Gomez (Customer Support)',
        email: 'viewer1@bcis.local',
        password: 'Viewer12345!',
        roleCode: SYSTEM_ROLES.READ_ONLY_VIEWER,
      },
    ];

    for (const u of demoUsers) {
      const hash = await hashPasswordHelper(u.password);
      const insertedUser = await db
        .insert(users)
        .values({
          username: u.username,
          fullName: u.fullName,
          email: u.email,
          passwordHash: hash,
          isActive: true,
        })
        .onConflictDoNothing()
        .returning();

      const userRecord =
        insertedUser[0] ??
        (await db.select().from(users).where(eq(users.username, u.username)).limit(1))[0];

      if (userRecord) {
        const roleRecord = (
          await db.select().from(roles).where(eq(roles.code, u.roleCode)).limit(1)
        )[0];

        if (roleRecord) {
          await db
            .insert(userRoles)
            .values({
              userId: userRecord.id,
              roleId: roleRecord.id,
              assignedBy: 'SYSTEM_SEED',
            })
            .onConflictDoNothing();
        }
      }
    }

    // Provide one synthetic route area and an assigned demo collector for collection walkthroughs.
    const [demoArea] = await db.insert(collectionAreas).values({
      code: 'MALAYBALAY',
      name: 'Malaybalay City',
      description: 'Synthetic demo collection area',
    }).onConflictDoNothing().returning();
    const area = demoArea ?? (await db.select().from(collectionAreas).where(eq(collectionAreas.code, 'MALAYBALAY')).limit(1))[0];
    const supervisor = (await db.select().from(users).where(eq(users.username, 'supervisor1')).limit(1))[0];
    if (area && supervisor) {
      await db.insert(collectorAssignments).values({
        userId: supervisor.id,
        collectionAreaId: area.id,
        assignedBy: 'SYSTEM_SEED',
        isActive: true,
      }).onConflictDoNothing();
    }

    console.log('✅ Seed complete with all 7 roles, permissions catalog, 6 demo users, and a demo collection area assignment.');
  } catch (err) {
    console.error('❌ Seeding error:', err);
    throw err;
  } finally {
    await client.end();
  }
}

if (process.argv[1]?.includes('seed.ts')) {
  seedDatabase().catch(() => process.exit(1));
}
