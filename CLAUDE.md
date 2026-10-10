# CLAUDE.md — BCIS Subscription Billing and Collection System

## Project
Windows desktop billing/collection system for Bukidnon Cable and Internet Services.
Electron (React 19 + TS strict) clients -> Fastify 5 API -> PostgreSQL. 3 concurrent office PCs on a LAN.

## Commands (keep this section updated)
- Install: `pnpm install`
- Dev API: `pnpm --filter api dev`
- Dev desktop: `pnpm --filter desktop dev`
- Typecheck: `pnpm typecheck`
- Lint: `pnpm lint`
- Unit/integration tests: `pnpm test`
- E2E: `pnpm test:e2e`
- Migrations: `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:seed`

## Hard rules
1. Renderer never touches PostgreSQL. contextIsolation=true, nodeIntegration=false, sandbox=true.
2. Money = integer centavos (or exact NUMERIC). No floats for money. Use packages/shared Money util.
3. Business logic lives in API services / packages/domain, never in React components.
4. Every route: Zod-validated input + explicit permission check in a preHandler.
5. Multi-step financial writes run in ONE DB transaction. Lock rows (FOR UPDATE) when allocating.
6. Posted financial records are never deleted/overwritten — reverse/void/adjust with linked records.
7. Every financial mutation writes an audit_logs row (actor, action, entity, reason, old/new values,
   timestamp). audit_logs is append-only.
8. All schema changes via migrations. Never edit the DB by hand. Migrations must run on a clean DB.
9. Never log passwords/tokens/secrets. No secrets in git. Maintain `.env.example`.
10. Synthetic data only. Never ask for or use real customer data.
11. TypeScript strict; no `any` without a justifying comment. Prefer small pure functions.

## Policies (see docs/business-rules.md)
- Allocation: oldest unpaid invoice first; manual allocation requires payment.allocate.manual.
- Overpayment/advance -> subscriber credit, auto-applied to future invoices; value never lost.
- GCash: proof = evidence only; only VERIFIED payments post; verified duplicate reference is blocked.
- Reversal: linked reversal record + audit; original and receipt number stay visible/reserved.
- Collector: shortage/overage recorded explicitly; cannot close as balanced when difference != 0.
- Numbers (invoice/receipt/etc.) are server-generated, unique, never reused.

## Workflow for every task
Read requirement -> inspect existing code -> identify domain/data/security rules -> plan ->
write tests first for financial logic -> implement smallest coherent slice -> migration + Zod ->
typecheck + lint + tests -> review diff for financial/security impact -> conventional commit.

## Definition of done
Tests written and passing (actually run), typecheck/lint clean, migration included, permissions
enforced server-side, audit logging in place for mutations, docs/decision-log.md updated.
