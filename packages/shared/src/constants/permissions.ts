/**
 * BCIS System Permissions Catalog
 * Granular permissions for server-side RBAC enforcement
 */
export const PERMISSIONS = {
  // Subscriber & Account Management
  SUBSCRIBER_VIEW: 'subscriber.view',
  SUBSCRIBER_MANAGE: 'subscriber.manage',

  // Service Plans & Types
  PLAN_VIEW: 'plan.view',
  PLAN_MANAGE: 'plan.manage',

  // Billing & Invoices
  BILLING_VIEW: 'billing.view',
  BILLING_GENERATE: 'billing.generate',
  INVOICE_VIEW: 'invoice.view',
  INVOICE_ADJUST: 'invoice.adjust',
  INVOICE_VOID: 'invoice.void',

  // Payments & Collections
  PAYMENT_VIEW: 'payment.view',
  PAYMENT_CREATE: 'payment.create',
  PAYMENT_VERIFY: 'payment.verify',
  PAYMENT_REVERSE: 'payment.reverse',
  PAYMENT_ALLOCATE_MANUAL: 'payment.allocate.manual',

  // Field Collections & Batches
  COLLECTION_VIEW: 'collection.view',
  COLLECTION_MANAGE: 'collection.manage',
  COLLECTION_RECONCILE: 'collection.reconcile',
  COLLECTION_CLOSE: 'collection.close',

  // Service Operations
  SERVICE_SUSPEND: 'service.suspend',
  SERVICE_RECONNECT: 'service.reconnect',

  // Reports
  REPORT_VIEW: 'report.view',
  REPORT_EXPORT: 'report.export',

  // System Administration & Security
  AUDIT_VIEW: 'audit.view',
  USER_VIEW: 'user.view',
  USER_MANAGE: 'user.manage',
  SETTINGS_VIEW: 'settings.view',
  SETTINGS_MANAGE: 'settings.manage',
  BACKUP_CREATE: 'backup.create',
  BACKUP_RESTORE: 'backup.restore',
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const SYSTEM_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  ADMINISTRATOR: 'ADMINISTRATOR',
  CASHIER: 'CASHIER',
  COLLECTION_SUPERVISOR: 'COLLECTION_SUPERVISOR',
  ACCOUNTING_AUDITOR: 'ACCOUNTING_AUDITOR',
  TECHNICIAN: 'TECHNICIAN',
  READ_ONLY_VIEWER: 'READ_ONLY_VIEWER',
} as const;

export type SystemRole = (typeof SYSTEM_ROLES)[keyof typeof SYSTEM_ROLES];
