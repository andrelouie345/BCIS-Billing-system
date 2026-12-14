import {
  pgTable,
  text,
  timestamp,
  varchar,
  boolean,
  integer,
  uuid,
  bigint,
  date,
  pgEnum,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// --- Enums ---
export const serviceTypeEnum = pgEnum('service_type', ['INTERNET', 'CABLE', 'COMBO']);
export const subscriberStatusEnum = pgEnum('subscriber_status', ['ACTIVE', 'INACTIVE', 'TERMINATED', 'ARCHIVED']);
export const serviceAccountStatusEnum = pgEnum('service_account_status', [
  'PENDING_INSTALLATION', 'ACTIVE', 'SUSPENDED', 'DISCONNECTED', 'TERMINATED',
]);

// --- Service Plans ---
// All monetary amounts are stored as integer centavos (bigint, mode:'number').
// No .default() on bigint columns — drizzle-kit has a BigInt serialization bug with defaults.
export const servicePlans = pgTable('service_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 30 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  serviceType: serviceTypeEnum('service_type').notNull(),
  monthlyRateCentavos: bigint('monthly_rate_centavos', { mode: 'number' }).notNull(),
  installationFeeCentavos: bigint('installation_fee_centavos', { mode: 'number' }).notNull().default(sql`0`),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  speedMbps: integer('speed_mbps'),
  channelCount: integer('channel_count'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type ServicePlan = typeof servicePlans.$inferSelect;
export type NewServicePlan = typeof servicePlans.$inferInsert;

// --- Plan Price History (insert-only; historical rates preserved) ---
export const planPriceHistory = pgTable('plan_price_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  planId: uuid('plan_id').notNull().references(() => servicePlans.id),
  oldRateCentavos: bigint('old_rate_centavos', { mode: 'number' }).notNull(),
  newRateCentavos: bigint('new_rate_centavos', { mode: 'number' }).notNull(),
  effectiveFrom: date('effective_from').notNull(),
  changedBy: text('changed_by').notNull(),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
export type PlanPriceHistory = typeof planPriceHistory.$inferSelect;

// --- Collection Areas / Routes ---
export const collectionAreas = pgTable('collection_areas', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 20 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
export type CollectionArea = typeof collectionAreas.$inferSelect;

// --- Subscribers (master record — soft-delete only via status) ---
export const subscribers = pgTable('subscribers', {
  id: uuid('id').defaultRandom().primaryKey(),
  accountNumber: varchar('account_number', { length: 30 }).notNull().unique(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  middleName: varchar('middle_name', { length: 100 }),
  primaryPhone: varchar('primary_phone', { length: 20 }),
  secondaryPhone: varchar('secondary_phone', { length: 20 }),
  email: varchar('email', { length: 255 }),
  street: text('street'),
  barangay: varchar('barangay', { length: 150 }),
  municipality: varchar('municipality', { length: 150 }).notNull().default('Malaybalay City'),
  province: varchar('province', { length: 100 }).notNull().default('Bukidnon'),
  collectionAreaId: uuid('collection_area_id').references(() => collectionAreas.id),
  status: subscriberStatusEnum('status').notNull().default('ACTIVE'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type Subscriber = typeof subscribers.$inferSelect;
export type NewSubscriber = typeof subscribers.$inferInsert;

// --- Service Accounts ---
export const serviceAccounts = pgTable('service_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  accountNumber: varchar('account_number', { length: 30 }).notNull().unique(),
  subscriberId: uuid('subscriber_id').notNull().references(() => subscribers.id),
  planId: uuid('plan_id').notNull().references(() => servicePlans.id),
  collectionAreaId: uuid('collection_area_id').references(() => collectionAreas.id),
  billingDueDay: integer('billing_due_day').notNull().default(15),
  billingStartDate: date('billing_start_date').notNull(),
  serviceStreet: text('service_street'),
  serviceBarangay: varchar('service_barangay', { length: 150 }),
  serviceMunicipality: varchar('service_municipality', { length: 150 }),
  activationRateCentavos: bigint('activation_rate_centavos', { mode: 'number' }).notNull(),
  status: serviceAccountStatusEnum('status').notNull().default('PENDING_INSTALLATION'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type ServiceAccount = typeof serviceAccounts.$inferSelect;
export type NewServiceAccount = typeof serviceAccounts.$inferInsert;

// --- Service Events (append-only status log) ---
export const serviceEvents = pgTable('service_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  eventType: varchar('event_type', { length: 50 }).notNull(),
  fromStatus: serviceAccountStatusEnum('from_status'),
  toStatus: serviceAccountStatusEnum('to_status').notNull(),
  reason: text('reason'),
  performedBy: text('performed_by').notNull(),
  notes: text('notes'),
  eventDate: timestamp('event_date', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
export type ServiceEvent = typeof serviceEvents.$inferSelect;

// --- Collector Assignments ---
export const collectorAssignments = pgTable('collector_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull(),
  collectionAreaId: uuid('collection_area_id').notNull().references(() => collectionAreas.id),
  isActive: boolean('is_active').notNull().default(true),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  assignedBy: text('assigned_by').notNull(),
}, (table) => [uniqueIndex('collector_assignments_user_area_uidx').on(table.userId, table.collectionAreaId)]);
export type CollectorAssignment = typeof collectorAssignments.$inferSelect;
