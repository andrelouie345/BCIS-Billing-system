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
