# BCIS Subscription Billing and Collection System

Windows desktop billing, invoicing, and collection system for **Bukidnon Cable and Internet Services (BCIS)**.

Designed for simultaneous operation across 3 office workstations (Admin, Cashier, Operations) communicating over a Local Area Network (LAN) with a centralized Fastify API and PostgreSQL database.

---

## Architecture Overview

- **Desktop Client (`apps/desktop`)**: Electron 34 + React 19 + TypeScript (strict) + Tailwind CSS 4 + TanStack Query.
- **Backend API (`apps/api`)**: Fastify 5 + TypeScript + Pino Structured Logging + Server-Enforced RBAC.
- **Database (`database/`)**: PostgreSQL 16 + Drizzle ORM + append-only financial ledgers.
- **Shared & Domain (`packages/shared`, `packages/domain`)**: Authoritative integer centavo (`bigint`) math and pure financial allocation rules.

---

## Getting Started

### 1. Prerequisites
- Node.js `20.x` or `22.x` / `24.x`
- `pnpm` (install with `npm install -g pnpm`)
- PostgreSQL 16 (or Docker Desktop for containerized database)

### 2. Database Setup
Start local PostgreSQL using Docker:
```bash
docker compose up -d
```
Or configure your local PostgreSQL instance and set `DATABASE_URL` in `.env`.

### 3. Installation
```bash
pnpm install
```

### 4. Running Development Servers
To start the Fastify API server:
```bash
pnpm --filter @bcis/api dev
```

To start the Electron desktop client:
```bash
pnpm --filter @bcis/desktop dev
```

---

## Verification & Testing

Run typecheck across all packages:
```bash
pnpm typecheck
```

Run test suite (financial rules, allocation engine, money math):
```bash
pnpm test
```

---

## Documentation
- [Architecture & Network Diagram](docs/architecture.md)
- [Business Rules & Financial Policies](docs/business-rules.md)
- [Architecture Decision Log](docs/decision-log.md)
- [Bug & Regression Log](docs/bug-log.md)
- [Developer Guidelines & Hard Rules](CLAUDE.md)
