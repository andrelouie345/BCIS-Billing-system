import {
  pgTable,
  text,
  timestamp,
  varchar,
  integer,
  uuid,
  bigint,
  date,
  pgEnum,
  boolean,
  primaryKey,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { subscribers, serviceAccounts, servicePlans } from './subscribers.js';
import { users } from './auth.js';

// --- Enums ---
export const invoiceStatusEnum = pgEnum('invoice_status', [
  'OPEN', 'PARTIAL', 'PAID', 'FORGIVEN', 'CANCELLED',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
  'CASH', 'GCASH', 'BANK_TRANSFER', 'CHECK', 'PAYMAYA', 'OTHER',
]);
export const reconnectionRequestStatusEnum = pgEnum('reconnection_request_status', ['REQUESTED', 'ASSIGNED', 'COMPLETED']);

export const remittanceStatusEnum = pgEnum('remittance_status', [
  'OPEN', 'IN_PROGRESS', 'SUBMITTED', 'REMITTED', 'RECONCILED', 'CLOSED', 'VERIFIED', 'DISCREPANCY',
]);
export const gcashProofStatusEnum = pgEnum('gcash_proof_status', [
  'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED',
]);

// --- Invoices (financially immutable after posting) ---
export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceNumber: varchar('invoice_number', { length: 30 }).notNull().unique(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  subscriberId: uuid('subscriber_id').notNull().references(() => subscribers.id),
  planId: uuid('plan_id').notNull().references(() => servicePlans.id),
  billingPeriodStart: date('billing_period_start').notNull(),
  billingPeriodEnd: date('billing_period_end').notNull(),
  dueDate: date('due_date').notNull(),
  // All monetary amounts stored as integer centavos
  principalCentavos: bigint('principal_centavos', { mode: 'number' }).notNull(),
  penaltyCentavos: bigint('penalty_centavos', { mode: 'number' }).notNull().default(sql`0`),
  discountCentavos: bigint('discount_centavos', { mode: 'number' }).notNull().default(sql`0`),
  totalAmountCentavos: bigint('total_amount_centavos', { mode: 'number' }).notNull(),
  paidAmountCentavos: bigint('paid_amount_centavos', { mode: 'number' }).notNull().default(sql`0`),
  balanceCentavos: bigint('balance_centavos', { mode: 'number' }).notNull(),
  status: invoiceStatusEnum('status').notNull().default('OPEN'),
  forgivenBy: text('forgiven_by'),
  forgivenAt: timestamp('forgiven_at', { withTimezone: true }),
  forgivenReason: text('forgiven_reason'),
  postedAt: timestamp('posted_at', { withTimezone: true }).defaultNow().notNull(),
  postedBy: text('posted_by').notNull(),
  notes: text('notes'),
});
export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;

// --- Invoice Line Items ---
export const invoiceLineItems = pgTable('invoice_line_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id),
  description: varchar('description', { length: 255 }).notNull(),
  amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
  type: varchar('type', { length: 30 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
export type InvoiceLineItem = typeof invoiceLineItems.$inferSelect;

// --- Payments ---
export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  orNumber: varchar('or_number', { length: 30 }).notNull().unique(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  subscriberId: uuid('subscriber_id').notNull().references(() => subscribers.id),
  paymentMethod: paymentMethodEnum('payment_method').notNull().default('CASH'),
  amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
  advanceCentavos: bigint('advance_centavos', { mode: 'number' }).notNull().default(sql`0`),
  referenceNumber: varchar('reference_number', { length: 100 }),
  paymentDate: date('payment_date').notNull(),
  receivedBy: text('received_by').notNull(),
  collectionAreaId: uuid('collection_area_id'),
  remittanceId: uuid('remittance_id'),
  voidedAt: timestamp('voided_at', { withTimezone: true }),
  voidedBy: text('voided_by'),
  voidReason: text('void_reason'),
  notes: text('notes'),
  postedAt: timestamp('posted_at', { withTimezone: true }).defaultNow().notNull(),
});
export type Payment = typeof payments.$inferSelect;
export type NewPayment = typeof payments.$inferInsert;

export const serviceReconnectionRequests = pgTable('service_reconnection_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  qualifyingPaymentId: uuid('qualifying_payment_id').notNull().references(() => payments.id),
  requestReason: text('request_reason').notNull(),
  status: reconnectionRequestStatusEnum('status').notNull().default('REQUESTED'),
  requestedBy: uuid('requested_by').notNull().references(() => users.id),
  requestedAt: timestamp('requested_at', { withTimezone: true }).defaultNow().notNull(),
  assignedTechnicianId: uuid('assigned_technician_id').references(() => users.id),
  assignedBy: uuid('assigned_by').references(() => users.id),
  assignedAt: timestamp('assigned_at', { withTimezone: true }),
  completionNotes: text('completion_notes'),
  completedBy: uuid('completed_by').references(() => users.id),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}, (table) => [
  uniqueIndex('service_reconnection_requests_one_open_per_account')
    .on(table.serviceAccountId)
    .where(sql`${table.status} in ('REQUESTED', 'ASSIGNED')`),
]);
export type ServiceReconnectionRequest = typeof serviceReconnectionRequests.$inferSelect;

export const gcashProofs = pgTable('gcash_proofs', {
  id: uuid('id').defaultRandom().primaryKey(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
  referenceNumber: varchar('reference_number', { length: 100 }).notNull(),
  evidenceKey: varchar('evidence_key', { length: 100 }).notNull().unique(),
  contentType: varchar('content_type', { length: 100 }).notNull(),
  status: gcashProofStatusEnum('status').notNull().default('PENDING_VERIFICATION'),
  submittedBy: text('submitted_by').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  reviewReason: text('review_reason'),
  paymentId: uuid('payment_id').references(() => payments.id),
});
export type GcashProof = typeof gcashProofs.$inferSelect;

export const paymentReversals = pgTable('payment_reversals', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id').notNull().references(() => payments.id).unique(),
  amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
  reason: text('reason').notNull(),
  reversedBy: text('reversed_by').notNull(),
  reversedAt: timestamp('reversed_at', { withTimezone: true }).defaultNow().notNull(),
});
export type PaymentReversal = typeof paymentReversals.$inferSelect;

// --- Payment Allocations ---
export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id').notNull().references(() => payments.id),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id),
  allocatedCentavos: bigint('allocated_centavos', { mode: 'number' }).notNull(),
  allocatedAt: timestamp('allocated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type PaymentAllocation = typeof paymentAllocations.$inferSelect;

// --- Penalty Configurations ---
export const penaltyConfigurations = pgTable('penalty_configurations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  surchargeRateBasisPoints: integer('surcharge_rate_basis_points').notNull().default(500),
  gracePeriodDays: integer('grace_period_days').notNull().default(7),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type PenaltyConfiguration = typeof penaltyConfigurations.$inferSelect;

// --- Remittances (daily collector cash-up) ---
export const remittances = pgTable('remittances', {
  id: uuid('id').defaultRandom().primaryKey(),
  remittanceNumber: varchar('remittance_number', { length: 30 }).notNull().unique(),
  collectorId: uuid('collector_id').notNull(),
  collectionDate: date('collection_date').notNull(),
  expectedCentavos: bigint('expected_centavos', { mode: 'number' }).notNull(),
  actualCentavos: bigint('actual_centavos', { mode: 'number' }),
  shortCentavos: bigint('short_centavos', { mode: 'number' }),
  overCentavos: bigint('over_centavos', { mode: 'number' }),
  status: remittanceStatusEnum('status').notNull().default('OPEN'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  verifiedBy: text('verified_by'),
  dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
  reconciledAt: timestamp('reconciled_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedBy: text('closed_by'),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
export type Remittance = typeof remittances.$inferSelect;
export type NewRemittance = typeof remittances.$inferInsert;

export const collectionBatchItems = pgTable('collection_batch_items', {
  batchId: uuid('batch_id').notNull().references(() => remittances.id),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id),
  routePosition: integer('route_position').notNull(),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.batchId, table.serviceAccountId] })]);

export const collectionBatchEvents = pgTable('collection_batch_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchId: uuid('batch_id').notNull().references(() => remittances.id),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  reason: text('reason'),
  performedBy: text('performed_by').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
});

// --- Advance Balance ---
export const advanceBalance = pgTable('advance_balance', {
  id: uuid('id').defaultRandom().primaryKey(),
  serviceAccountId: uuid('service_account_id').notNull().references(() => serviceAccounts.id).unique(),
  balanceCentavos: bigint('balance_centavos', { mode: 'number' }).notNull().default(sql`0`),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
export type AdvanceBalance = typeof advanceBalance.$inferSelect;

export const advanceApplications = pgTable('advance_applications', {
  id: uuid('id').defaultRandom().primaryKey(),
  advanceBalanceId: uuid('advance_balance_id').notNull().references(() => advanceBalance.id),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id),
  amountCentavos: bigint('amount_centavos', { mode: 'number' }).notNull(),
  appliedBy: text('applied_by').notNull(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).defaultNow().notNull(),
});
