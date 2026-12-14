# BCIS Architecture & Design Decision Log

This log records major technical and architectural decisions, trade-offs, and rationale.

---

## Decision 1: Monorepo Architecture with PNPM Workspaces
- **Context**: Need clear separation between Electron desktop client, Fastify API, Database models, and shared financial business logic.
- **Decision**: Adopt a PNPM monorepo with `apps/desktop`, `apps/api`, `packages/shared`, `packages/domain`, and `database/`.
- **Trade-offs / Rationale**:
  - *Pros*: Code sharing for Zod schemas, permission catalogs, and the `Money` utility without duplication; unified typechecking and linting.
  - *Cons*: Slightly more setup in root scripts.

## Decision 2: BigInt Centavos for Authoritative Financial Math
- **Context**: JavaScript `Number` types use IEEE-754 binary floating-point representation, causing rounding drift (e.g. `0.1 + 0.2 !== 0.3`).
- **Decision**: All financial operations must use the `Money` value object backed by `bigint` centavos.
- **Trade-offs / Rationale**:
  - *Pros*: Guaranteed exact math, zero lost centavos, deterministic allocation.
  - *Cons*: Requires explicit conversion at the presentation and API parsing boundaries.

## Decision 3: Fastify 5 + Drizzle ORM for the API Server
- **Context**: Need high-performance, TypeScript-first HTTP server with robust schema validation, connection pooling, and migration safety.
- **Decision**: Fastify 5 paired with Drizzle ORM and `postgres` driver.
- **Trade-offs / Rationale**:
  - *Pros*: Fastify provides first-class schema validation and performant request logging via Pino; Drizzle ORM allows explicit, type-safe SQL and full transaction control without heavy runtime overhead.

## Decision 4: Secure Electron Architecture with Narrow Preload Bridge
- **Context**: Workstation security and preventing malicious renderer code from performing unauthorized database queries.
- **Decision**: Enable `contextIsolation: true`, `sandbox: true`, disable `nodeIntegration: false`. The renderer communicates strictly over HTTP with Fastify.
- **Trade-offs / Rationale**:
  - *Pros*: Defense-in-depth; ensures server-side RBAC can never be bypassed from client-side manipulation.

## Decision 5: Service Lifecycle and Payment/Collection Route Continuation
- **Context**: The billing and collection domain rules are now in place, and the next meaningful system value is to enforce service transitions and payment/collection posting through authenticated API routes.
- **Decision**: Continue the phase sequence with explicit service suspension/reconnect rules, payment posting with oldest-first allocation, and remittance variance tracking through server-side route handlers and append-only audit logging.
- **Trade-offs / Rationale**:
  - *Pros*: Keeps the workflow aligned with the project’s business rules while ensuring financial writes remain atomic and auditable.
  - *Cons*: Requires stricter DB transaction coordination and careful validation of reference IDs and monetary arithmetic at route boundaries.

## Decision 6: Tracked Schema Alignment and Sequential Financial Numbers
- **Context**: The initial handwritten SQL migration and current Drizzle declarations had diverged, and the empty migration journal made a fresh database appear migrated without creating tables.
- **Decision**: Register the existing initial migration, align runtime schema through additive follow-up migrations, and allocate invoice, receipt, and collection numbers from locked counter rows inside their write transactions.
- **Trade-offs / Rationale**:
  - *Pros*: Fresh setup is reproducible, existing auth metadata is preserved, and concurrent financial writes cannot reuse numbers.
  - *Cons*: Databases with the initial migration already marked applied must run the follow-up migrations in order.

## Decision 7: Receivables Reporting and Unsupported Workflow Boundaries
- **Context**: The desktop navigation exposed phases whose server workflows were only partially available.
- **Decision**: Calculate aging totals across all open invoices, provide complete XLSX/PDF exports, require evidence review before GCash posting, preserve reversals as linked records, and model collection lifecycle transitions server-side.
- **Trade-offs / Rationale**:
  - *Pros*: UI totals remain complete across pagination, permissions stay enforced by the API, and financial state transitions are auditable.
  - *Cons*: Proof files currently reside on one API host; ledger-grade reversal entries still need a dedicated model.

## Decision 8: Suspension Review Queue
- **Context**: Operators needed a consistent way to identify accounts that crossed the configured arrears threshold before taking a service action.
- **Decision**: Add a permission-protected API query and desktop review queue based on active services with unpaid invoices at least the configured number of months past due. The queue is advisory; suspension remains an explicit, reasoned, audited operator action.
- **Trade-offs / Rationale**:
  - *Pros*: The threshold is applied consistently on the server, and outstanding balances remain exact centavos through display.
  - *Cons*: This does not replace a formal service suspension approval workflow or a future-dated notice process.

## Decision 9: Audited Business Settings
- **Context**: The settings navigation previously had no server-backed business configuration, despite seeded grace-period and suspension-threshold values.
- **Decision**: Expose a bounded settings allowlist through permission-protected API endpoints and an audited desktop form. Validate numeric ranges at the API boundary.
- **Trade-offs / Rationale**:
  - *Pros*: Authorized administrators can change the invoice grace period and suspension review threshold without direct database access, and the old/new values are recorded.
  - *Cons*: API connection settings remain workstation-local; backup and restore operations still require a deployment-specific storage and recovery design.

## Decision 10: Payment-Gated Service Reconnection
- **Context**: The direct reconnect endpoint could restore an account without proving payment or recording a technician visit, despite the documented reconnection sequence.
- **Decision**: Require a posted non-reversed payment and zero open invoice balance to request reconnection; require administrator assignment to an active Technician and completion by that technician or an administrator. Lock the service account and request in one transaction and append both service-event and audit records.
- **Trade-offs / Rationale**:
  - *Pros*: Reconnection has an attributable payment, assigned technician, and completion record, with eligibility rechecked at completion.
  - *Cons*: No customer notification or request rejection/cancellation workflow is included yet.

## Decision 11: Collector-to-Area Administration
- **Context**: Collection routes could previously record a collector and accounts without a persistent area assignment tying the collector to the route's service geography.
- **Decision**: Add audited collection area and collector assignment management. Require a collector to have an active area assignment before batch creation, and require every routed service account to belong to one of those assigned areas.
- **Trade-offs / Rationale**:
  - *Pros*: Dispatch is checked server-side, collector choices reflect active assignments, and seed data includes a synthetic Malaybalay demo area for walkthroughs.
  - *Cons*: Service accounts without an assigned area cannot be placed on a route until their area is maintained.
