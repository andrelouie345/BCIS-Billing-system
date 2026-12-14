# BCIS Presentation Guide

## One sentence

BCIS is a LAN-based subscription billing and collections desktop system: Electron workstations use a permission-checked REST API, and PostgreSQL stores the shared operational and financial records.

## Technology stack

- **Desktop:** Electron 34, React 19, TypeScript, Tailwind CSS 4, TanStack Query.
- **API:** Node.js, Fastify 5, TypeScript, Zod validation, Pino logging, JWT authentication, Argon2id password hashes, and server-enforced role permissions.
- **Database:** PostgreSQL 16 with Drizzle ORM and tracked SQL migrations.
- **Shared logic:** pnpm workspace packages for shared schemas and domain rules; currency uses integer centavos/`bigint` to avoid floating-point rounding errors.
- **Deployment shape:** multiple desktop clients can connect over a LAN to one API and database host. The desktop does not connect directly to PostgreSQL.

## Features to demonstrate

1. Sign in as administrator and explain that server permissions control access by role.
2. Show subscriber/service account and plan management, then create a billing run and generated invoice.
3. Receive a payment and show the receipt and oldest-unpaid-invoice allocation.
4. Show GCash evidence review: uploaded proof stays pending until an authorized reviewer verifies it; proof is not itself a posted payment.
5. Show collection batches, route sheets, remittance reconciliation, and shortage/overage recording.
6. Show receivables aging and CSV/XLSX/PDF exports.
7. Show operations: suspension candidates, configurable grace/suspension thresholds, and the payment-gated reconnection request/technician workflow.
8. Show audit records for sensitive actions.

Use synthetic/demo records. The seed supplies demo user accounts and settings; it does not guarantee a populated subscriber/invoice dataset, so prepare records before relying on populated dashboards.

## Demo accounts

These are local seed credentials, not external service credentials. They work after migrations and seeding. The admin password can be overridden with `ADMIN_INITIAL_PASSWORD` before seeding.

| Role | Username | Seed password |
|---|---|---|
| Super administrator | `admin` | `Admin12345!` by default |
| Cashier | `cashier1` | `Cashier12345!` |
| Collection supervisor | `supervisor1` | `Super12345!` |
| Accounting auditor | `auditor1` | `Audit12345!` |
| Technician | `tech1` | `Tech12345!` |
| Read-only viewer | `viewer1` | `Viewer12345!` |

For a role-based access demonstration, sign in as admin, then cashier or auditor to show that available actions differ. The login screen includes quick-fill buttons for these accounts.

## Local presentation setup

Needs Node.js 20/22/24, pnpm, and Docker Desktop (or PostgreSQL 16). From the repository root:

```bash
Copy-Item .env.example .env
docker compose up -d
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm --filter @bcis/api dev
pnpm --filter @bcis/desktop dev
```

The API defaults to `http://localhost:3001`; the default local database is `bcis_billing` on `localhost:5432`. `.env.example` includes local development DB values and a placeholder JWT secret. No live GCash, bank, cloud, or email credentials are required: payment proof is handled as a manual review workflow. Do not reuse development secrets or demo passwords for a real deployment.

## Accurate scope statement

Payment posting, allocation, invoice generation, exports, audit trails, collection lifecycle, suspension review, business settings, and payment-gated technician reconnection workflows are implemented. The business-rules document still identifies general-ledger reversal entries and backup/restore as unfinished. Late-penalty charging is inactive because the policy is not defined. Present these as known future work rather than completed features.

## Likely instructor questions

- **Why centavos?** Integer arithmetic prevents fractional-centavo rounding errors in financial calculations.
- **Why an API between desktop and database?** It centralizes validation, authentication, authorization, and transactional writes for all LAN clients.
- **How are payments allocated?** Oldest unpaid invoice first by default; authorized manual allocation is available.
- **How is GCash handled?** The app stores submitted proof for review. Only verified proof becomes a posted payment; it does not call a payment provider.
- **How is access controlled?** Passwords are hashed, requests use authenticated tokens, and each API route checks the user's permissions.
