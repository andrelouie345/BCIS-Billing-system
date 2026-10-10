# BCIS System Architecture

## 1. System Overview
The **BCIS Subscription Billing and Collection System** is a client-server financial application designed for Bukidnon Cable and Internet Services (BCIS). It is engineered for concurrent use across three dedicated office workstations (Admin, Cashier, Operations) communicating over a secure Local Area Network (LAN) with a centralized Fastify API server backed by PostgreSQL.

---

## 2. High-Level Architecture Diagram

```mermaid
flowchart TD
    subgraph Workstations [Local Area Network - Office Workstations]
        PC1["PC 1: Owner / Administrator\n(Electron Desktop App)"]
        PC2["PC 2: Cashier Station\n(Electron Desktop App)"]
        PC3["PC 3: Operations & Supervisor\n(Electron Desktop App)"]
    end

    subgraph ServerHost [Host Machine / Server]
        FastifyAPI["Fastify 5 API Server\n(Node.js + TypeScript)\n- Port 3001\n- Zod 4 Validation\n- Pino Structured Logging\n- Server-Enforced RBAC"]
        
        subgraph Storage [Persistent Storage]
            Postgres[("PostgreSQL Database\n- Drizzle ORM\n- Integer Centavo Money Math\n- Append-Only Financial Ledgers\n- Row Locks & Sequences")]
            Attachments["File Storage\n- Proofs & Attachments\n- Random UUID Pathnames"]
            Backups["Backup Archives\n- SHA-256 Checksums\n- pg_dump Data Files"]
            AuditLogs["Audit Log Subsystem\n- Read-Only & Append-Only"]
        end
    end

    PC1 -->|"HTTP / REST API (LAN)"| FastifyAPI
    PC2 -->|"HTTP / REST API (LAN)"| FastifyAPI
    PC3 -->|"HTTP / REST API (LAN)"| FastifyAPI

    FastifyAPI -->|"ACID Transactions\n(Drizzle ORM / pg)"| Postgres
    FastifyAPI -->|"Secure Ingestion"| Attachments
    FastifyAPI -->|"Automated Verification"| Backups
    FastifyAPI -->|"Immutable Event Write"| AuditLogs
```

---

## 3. Tier Responsibilities & Boundaries

### A. Desktop Client Tier (`apps/desktop`)
- **Technology**: Electron, React 19, Tailwind CSS 4, TanStack Query, Lucide icons.
- **Security Sandboxing**:
  - `contextIsolation: true`
  - `nodeIntegration: false`
  - `sandbox: true`
  - Content Security Policy (CSP) blocking inline scripts and untrusted domains.
- **Preload Bridge**: Narrow typed bridge (`window.bcisApi`) exposing only LAN configuration, application versioning, and native print dispatch.
- **Zero Database Access**: The desktop client has **zero** direct connection to PostgreSQL or file storage. All operations must proceed via Fastify REST endpoints.

### B. Application Server Tier (`apps/api`)
- **Technology**: Fastify 5, TypeScript (strict), Pino logger, Zod 4.
- **Security & Authorization**:
  - Fastify `preHandler` middleware validating authentication tokens and specific RBAC permission keys (e.g. `billing.generate`, `payment.verify`, `collection.close`).
  - Strict input validation on all request bodies, params, query parameters, and uploaded files.
- **Financial Concurrency & Immutability**:
  - All multi-table financial postings (invoices, payments, allocations, ledger entries) execute in a **single PostgreSQL transaction**.
  - Row-level locking (`SELECT ... FOR UPDATE`) prevents concurrent race conditions on subscriber balances and number counters.

### C. Pure Domain Tier (`packages/domain` & `packages/shared`)
- **Authoritative Money**: No floating-point math. All monetary calculations are performed in integer centavos (`bigint`) via the `Money` value object.
- **Pure Logic**: Payment allocation rules (Oldest-First, Proportional, Advance Credit) and Invoice Status engine are pure, deterministic functions tested against edge cases.

### D. Data & Storage Tier (`database/` + PostgreSQL)
- **PostgreSQL Database**: Authoritative source of truth for accounts, subscriptions, billing cycles, invoices, payments, receipts, remittances, and audit logs.
- **Append-Only Guarantees**: Audit logs, ledger entries, and payment allocations cannot be edited or deleted. Modifications are handled via linked reversals and adjustments.
