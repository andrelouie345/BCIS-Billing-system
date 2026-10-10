# BCIS Business Rules & Domain Policies

This document records the authoritative business rules and financial policies governing Bukidnon Cable and Internet Services (BCIS).

---

## 1. Monetary Calculations & Storage
- **Centavo Standard**: All currency values are stored as integer centavos (`bigint` / exact `NUMERIC(14,2)`). Standard floating-point IEEE-754 arithmetic is strictly prohibited in financial domain code.
- **Display Standard**: Right-aligned, formatted with Philippine Peso symbol `₱`, comma thousands separators, and exact 2 decimal places (e.g. `₱1,234.56`).

---

## 2. Key Business Policy Decisions

### Policy 1: Payment Allocation
- **Default Algorithm**: Oldest unpaid invoice first (ordered by `due_date ASC`, `invoice_date ASC`, `id ASC`).
- **Manual Allocation**: Allowed only with explicit `payment.allocate.manual` permission. Manual allocation amounts must sum to $\le$ payment amount, and each allocation item must be $\le$ that specific invoice's remaining balance.

### Policy 2: Partial Payments
- Represented by records in `payment_allocations`.
- An invoice's `paid_amount` and `remaining_balance` are derived directly from the sum of its linked allocations. Status transitions to `PARTIALLY_PAID`.

### Policy 3: Advance Payments & Overpayments
- Any payment amount exceeding the total open invoice balances is posted as an **Unapplied Subscriber Credit** on the subscriber's ledger.
- Value is never lost or discarded.
- Unapplied credit is automatically applied (oldest-first) during future billing invoice generation, creating formal allocation and ledger entries.

### Policy 4: Invoice Lifecycle & States
- **States**: `DRAFT`, `UNPAID`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `VOID`, `CREDITED`.
- `OVERDUE` is derived from `due_date + grace_period_days` (configured in `application_settings`).

### Policy 5: Idempotent Billing & Duplicate Prevention
- Unique constraint: `UNIQUE(service_account_id, billing_period)` for non-void invoices.
- Billing generation is idempotent and safe to run multiple times without duplicating invoices.

### Policy 6: GCash Verification & Proof Handling
- An uploaded payment proof is treated strictly as **Evidence**, not payment.
- Flow: `RECORDED` $\to$ `PENDING_VERIFICATION` $\to$ `VERIFIED` or `REJECTED`.
- Only `VERIFIED` proofs post payments, allocations, and ledger entries.
- Duplicate GCash reference numbers on verified payments are hard-blocked via unique partial index.

### Policy 7: Payment Reversals
- Reversals require `payment.reverse` permission and a mandatory audit reason.
- Creates a linked `payment_reversals` record and reversing ledger entries.
- Restores original invoice balances and statuses.
- The original payment remains visible, and the associated receipt is marked `VOID` while keeping its number reserved.

### Policy 8: House-to-House Collector Accountability
- Forward-only batch states: `OPEN` $\to$ `IN_PROGRESS` $\to$ `SUBMITTED` $\to$ `REMITTED` $\to$ `RECONCILED` $\to$ `CLOSED`.
- Remittance compares expected cash against actual collected cash.
- Non-zero differences are recorded explicitly as `SHORTAGE` or `OVERAGE`. A batch cannot be closed as "balanced" if a discrepancy exists.

### Policy 9: Service Suspension & Reconnection
- Candidate accounts are flagged when arrears exceed configured overdue thresholds or grace periods.
- Actual suspension is an approved, recorded action appending an event to `service_events`.
- Reconnection follows a formal workflow: qualifying payment $\to$ request $\to$ technician assignment $\to$ completion.

### Policy 10: Sequential Number Generation
- Invoice, receipt, subscriber account, service account, and batch numbers are generated server-side using locked counter rows in `number_counters` inside database transactions.
- Number formats: `INV-YYYY-XXXXXX`, `RCPT-XXXXXX`, `SUB-XXXXXX`, `SRV-XXXXXX`, `BATCH-YYYY-XXXX`.
