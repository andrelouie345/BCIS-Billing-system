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
- Active service accounts with a billing start date on or before the billing period end are eligible; suspended accounts are included only when explicitly requested.
- Billing generation is idempotent and safe to run multiple times without duplicating invoices. Invoice numbers use the locked yearly counter.
- Installation fees are charged only in the first billing period containing the service account's billing start date; the monthly plan rate continues in later periods.

### Policy 6: GCash Verification & Proof Handling
- An uploaded payment proof is treated strictly as **Evidence**, not payment.
- Flow: upload evidence $\to$ `PENDING_VERIFICATION` $\to$ `VERIFIED` or `REJECTED`.
- Only `VERIFIED` proofs post payments, allocations, and ledger entries.
- Duplicate active GCash reference numbers are hard-blocked by a case-insensitive partial unique index.
- Proofs accept PNG, JPEG, or PDF files up to 8 MiB; files are stored under generated UUID names on the API host.

### Policy 7: Payment Reversals
- Reversals require `payment.reverse` permission and a mandatory audit reason.
- Creates a linked `payment_reversals` record and restores allocated invoice balances and unapplied credit.
- The original payment remains visible, and the associated receipt is marked `VOID` while keeping its number reserved.
- If advance credit has already been consumed, reversal is blocked for manual reconciliation rather than allowing a negative subscriber credit.

### Policy 8: House-to-House Collector Accountability
- Forward-only batch states: `OPEN` $\to$ `IN_PROGRESS` $\to$ `SUBMITTED` $\to$ `REMITTED` $\to$ `RECONCILED` $\to$ `CLOSED`.
- Route assignments are retained with route position; collector payments must reference an assigned account on an `IN_PROGRESS` batch.
- Remittance compares expected cash against actual collected cash.
- Non-zero differences are recorded explicitly as `SHORTAGE` or `OVERAGE`. A batch with a discrepancy requires a closure reason and is never represented as balanced.

### Policy 9: Service Suspension & Reconnection
- Candidate accounts are flagged when an unpaid invoice is at least the configured suspension threshold past due.
- Actual suspension is an explicit operator action with a reason and append-only `service_events` and audit records.
- Reconnection requires a posted, non-reversed payment and zero outstanding invoice balance, followed by request $\to$ administrator technician assignment $\to$ assigned technician completion.
- The request stores its qualifying payment and lifecycle timestamps; completion rechecks the balance and payment before restoring service.

### Policy 10: Sequential Number Generation
- Invoice, receipt, subscriber account, service account, and batch numbers are generated server-side using locked counter rows in `number_counters` inside database transactions.
- Number formats: `INV-YYYY-XXXXXX`, `RCPT-XXXXXX`, `SUB-XXXXXX`, `SRV-XXXXXX`, `BATCH-YYYY-XXXX`.

### Current API Boundaries
- GCash evidence is stored on the API host under `uploads/payment-proofs`; configure durable storage and backups before multi-host production deployment.
- Reversal refuses to proceed if the payment's unapplied credit has already been consumed; general-ledger reversing entries are not yet modeled.
- Receivables aging uses current, 1–30, 31–60, 61–90, and 91+ day buckets. The desktop exports the full report as XLSX or PDF and the summary as CSV.
- Manual payment allocation and automatic advance-credit application during billing are implemented. The operations screen calculates advisory suspension candidates from the configured month threshold; suspension still requires an operator action and reason.
- Collection areas and collector assignments are administered through permission-protected API routes. Batch creation requires an active collector-area assignment, and every routed service account must belong to an area assigned to that collector.
- Generalized financial ledger reversal entries and backup/restore workflows remain unimplemented.
- Invoice overdue status and receivables aging now use the configured grace period. Late-penalty charging remains inactive because the billing policy for applying the configured penalty rate is not defined.
