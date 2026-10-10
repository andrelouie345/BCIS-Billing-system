# BCIS Role & Permission Authorization Matrix

This document defines the server-enforced role-based access control (RBAC) matrix for the BCIS Billing and Collection System.

All permissions listed below are strictly validated in Fastify `preHandler` hooks. Hiding UI navigation elements is purely cosmetic—any direct API request by an unauthorized role is rejected with HTTP `403 Forbidden`.

---

## 1. System Roles Summary

| Role Code | Role Name | Description |
| :--- | :--- | :--- |
| **`SUPER_ADMIN`** | Owner / Super Administrator | Unrestricted system and financial control, backup restore, settings, user management |
| **`ADMINISTRATOR`** | Administrator | Business operations oversight, billing generation, user management, and configuration |
| **`CASHIER`** | Cashier | Over-the-counter payments, customer receipt issuance, and ledger viewing |
| **`COLLECTION_SUPERVISOR`**| Collection Supervisor | Route management, batch dispatch, collector remittance, and field reconciliation |
| **`ACCOUNTING_AUDITOR`** | Accounting / Auditor | Read-only financial audits, AR aging reviews, and immutable audit log verification |
| **`TECHNICIAN`** | Technician / Field Ops | Field service orders, disconnection execution, and reconnection completion |
| **`READ_ONLY_VIEWER`** | Read-only Viewer | Read-only visibility for general inquiry and customer assistance |

---

## 2. Granular Role-Permission Matrix

| Module | Permission Key | Description | Super Admin | Admin | Cashier | Coll. Sup. | Auditor | Tech | Viewer |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Subscribers** | `subscriber.view` | View subscriber master list & profiles | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| | `subscriber.manage` | Create/edit subscribers & service accounts | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Plans** | `plan.view` | View plans and pricing | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ✅ |
| | `plan.manage` | Create/edit service plans & rates | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Billing** | `billing.view` | View billing cycles and runs | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| | `billing.generate` | Trigger monthly billing run | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `invoice.view` | View invoices & Statements of Account | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| | `invoice.adjust` | Create debit/credit invoice adjustments | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `invoice.void` | Void issued invoices with reason | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Payments** | `payment.view` | View receipts & payment history | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| | `payment.create` | Post cash/cheque/transfer payments | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ |
| | `payment.verify` | Approve/reject GCash payment proofs | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| | `payment.reverse` | Reverse posted payments with reason | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `payment.allocate.manual` | Manual invoice payment allocation | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Collections**| `collection.view` | View batches, areas, route sheets | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ❌ |
| | `collection.manage` | Create batches, assign collectors | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| | `collection.reconcile`| Record remittance, shortage/overage | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| | `collection.close` | Authorize batch closure | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| **Operations** | `service.suspend` | Execute account suspension | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ | ❌ |
| | `service.reconnect` | Process service reconnection | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ | ❌ |
| **Reports** | `report.view` | Access financial & operational reports | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| | `report.export` | Export reports to PDF and XLSX | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ |
| **Admin** | `audit.view` | Read-only access to audit logs | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| | `user.view` | View system users and roles | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `user.manage` | Create/edit users, reset lockouts | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `settings.view` | View application parameters | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `settings.manage` | Edit system settings and thresholds | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `backup.create` | Create system and database backups | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| | `backup.restore` | Restore database (Owner only) | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

---

## 3. Security Enforcement Rules
1. **Server Authority**: Every Fastify route verifies `requirePermission(KEY)`.
2. **Immutable Audit Logs**: All user management mutations (`USER_CREATED`, `USER_UPDATED`, `USER_LOCKOUT_RESET`), failed logins, and authentication events are written to the append-only `audit_logs` table.
3. **Session Revocation**: Logout actively marks the session as `isRevoked: true` in PostgreSQL, preventing further token usage.
