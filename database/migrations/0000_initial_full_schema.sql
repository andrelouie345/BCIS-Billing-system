-- BCIS Billing System — Full Schema Migration
-- Generated manually due to drizzle-kit BigInt serialization limitation
-- All monetary values stored as BIGINT (integer centavos)

-- =============================================
-- EXTENSIONS
-- =============================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =============================================
-- ENUMS
-- =============================================
DO $$ BEGIN
  CREATE TYPE service_type AS ENUM ('INTERNET', 'CABLE', 'COMBO');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE subscriber_status AS ENUM ('ACTIVE', 'INACTIVE', 'TERMINATED', 'ARCHIVED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE service_account_status AS ENUM (
    'PENDING_INSTALLATION', 'ACTIVE', 'SUSPENDED', 'DISCONNECTED', 'TERMINATED'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE invoice_status AS ENUM ('OPEN', 'PARTIAL', 'PAID', 'FORGIVEN', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE payment_method AS ENUM ('CASH', 'GCASH', 'BANK_TRANSFER', 'CHECK', 'PAYMAYA', 'OTHER');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE remittance_status AS ENUM ('OPEN', 'SUBMITTED', 'VERIFIED', 'DISCREPANCY');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- (auth enums were in Phase 1 migration; re-check if they exist)
DO $$ BEGIN
  CREATE TYPE user_status AS ENUM ('ACTIVE', 'INACTIVE', 'LOCKED');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- =============================================
-- SETTINGS & COUNTERS (Phase 1)
-- =============================================
CREATE TABLE IF NOT EXISTS application_settings (
  key        VARCHAR(100) PRIMARY KEY,
  value      TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS id_counters (
  name       VARCHAR(100) PRIMARY KEY,
  current_value BIGINT NOT NULL DEFAULT 0,
  prefix     VARCHAR(10),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================
-- AUTH (Phase 2)
-- =============================================
CREATE TABLE IF NOT EXISTS roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(50) NOT NULL UNIQUE,
  description TEXT,
  is_system   BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  module      VARCHAR(50),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username            VARCHAR(50) NOT NULL UNIQUE,
  password_hash       TEXT NOT NULL,
  full_name           VARCHAR(150) NOT NULL,
  email               VARCHAR(255),
  status              user_status NOT NULL DEFAULT 'ACTIVE',
  failed_login_count  INTEGER NOT NULL DEFAULT 0,
  locked_until        TIMESTAMPTZ,
  last_login_at       TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_revoked  BOOLEAN NOT NULL DEFAULT false,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at  TIMESTAMPTZ
);

-- =============================================
-- AUDIT LOGS (Phase 2 — append-only)
-- =============================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id),
  username    TEXT NOT NULL,
  action      VARCHAR(100) NOT NULL,
  entity      VARCHAR(100) NOT NULL,
  entity_id   TEXT,
  old_value   JSONB,
  new_value   JSONB,
  ip_address  TEXT,
  notes       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent updates and deletes on audit_logs
CREATE OR REPLACE FUNCTION audit_logs_immutable()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs are immutable: % on % is not allowed', TG_OP, TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();

-- =============================================
-- PHASE 3 — PLANS, SUBSCRIBERS, ACCOUNTS
-- =============================================

CREATE TABLE IF NOT EXISTS service_plans (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code                     VARCHAR(30) NOT NULL UNIQUE,
  name                     VARCHAR(150) NOT NULL,
  service_type             service_type NOT NULL,
  monthly_rate_centavos    BIGINT NOT NULL,
  installation_fee_centavos BIGINT NOT NULL DEFAULT 0,
  description              TEXT,
  is_active                BOOLEAN NOT NULL DEFAULT true,
  speed_mbps               INTEGER,
  channel_count            INTEGER,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_price_history (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id              UUID NOT NULL REFERENCES service_plans(id),
  old_rate_centavos    BIGINT NOT NULL,
  new_rate_centavos    BIGINT NOT NULL,
  effective_from       DATE NOT NULL,
  changed_by           TEXT NOT NULL,
  reason               TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collection_areas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(20) NOT NULL UNIQUE,
  name        VARCHAR(150) NOT NULL,
  description TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS subscribers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_number     VARCHAR(30) NOT NULL UNIQUE,
  first_name         VARCHAR(100) NOT NULL,
  last_name          VARCHAR(100) NOT NULL,
  middle_name        VARCHAR(100),
  primary_phone      VARCHAR(20),
  secondary_phone    VARCHAR(20),
  email              VARCHAR(255),
  street             TEXT,
  barangay           VARCHAR(150),
  municipality       VARCHAR(150) NOT NULL DEFAULT 'Malaybalay City',
  province           VARCHAR(100) NOT NULL DEFAULT 'Bukidnon',
  collection_area_id UUID REFERENCES collection_areas(id),
  status             subscriber_status NOT NULL DEFAULT 'ACTIVE',
  notes              TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_accounts (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_number            VARCHAR(30) NOT NULL UNIQUE,
  subscriber_id             UUID NOT NULL REFERENCES subscribers(id),
  plan_id                   UUID NOT NULL REFERENCES service_plans(id),
  collection_area_id        UUID REFERENCES collection_areas(id),
  billing_due_day           INTEGER NOT NULL DEFAULT 15,
  billing_start_date        DATE NOT NULL,
  service_street            TEXT,
  service_barangay          VARCHAR(150),
  service_municipality      VARCHAR(150),
  activation_rate_centavos  BIGINT NOT NULL,
  status                    service_account_status NOT NULL DEFAULT 'PENDING_INSTALLATION',
  notes                     TEXT,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_events (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_account_id  UUID NOT NULL REFERENCES service_accounts(id),
  event_type          VARCHAR(50) NOT NULL,
  from_status         service_account_status,
  to_status           service_account_status NOT NULL,
  reason              TEXT,
  performed_by        TEXT NOT NULL,
  notes               TEXT,
  event_date          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collector_assignments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  collection_area_id UUID NOT NULL REFERENCES collection_areas(id),
  is_active          BOOLEAN NOT NULL DEFAULT true,
  assigned_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_by        TEXT NOT NULL
);

-- =============================================
-- PHASE 4 — BILLING & PAYMENTS
-- =============================================

CREATE TABLE IF NOT EXISTS invoices (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number       VARCHAR(30) NOT NULL UNIQUE,
  service_account_id   UUID NOT NULL REFERENCES service_accounts(id),
  subscriber_id        UUID NOT NULL REFERENCES subscribers(id),
  plan_id              UUID NOT NULL REFERENCES service_plans(id),
  billing_period_start DATE NOT NULL,
  billing_period_end   DATE NOT NULL,
  due_date             DATE NOT NULL,
  principal_centavos   BIGINT NOT NULL,
  penalty_centavos     BIGINT NOT NULL DEFAULT 0,
  discount_centavos    BIGINT NOT NULL DEFAULT 0,
  total_amount_centavos BIGINT NOT NULL,
  paid_amount_centavos  BIGINT NOT NULL DEFAULT 0,
  balance_centavos     BIGINT NOT NULL,
  status               invoice_status NOT NULL DEFAULT 'OPEN',
  forgiven_by          TEXT,
  forgiven_at          TIMESTAMPTZ,
  forgiven_reason      TEXT,
  posted_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted_by            TEXT NOT NULL,
  notes                TEXT,
  CONSTRAINT invoice_amounts_valid CHECK (
    principal_centavos >= 0
    AND penalty_centavos >= 0
    AND discount_centavos >= 0
    AND total_amount_centavos >= 0
    AND paid_amount_centavos >= 0
    AND balance_centavos >= 0
    AND balance_centavos = total_amount_centavos - paid_amount_centavos
  )
);

CREATE TABLE IF NOT EXISTS invoice_line_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      UUID NOT NULL REFERENCES invoices(id),
  description     VARCHAR(255) NOT NULL,
  amount_centavos BIGINT NOT NULL,
  type            VARCHAR(30) NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  or_number           VARCHAR(30) NOT NULL UNIQUE,
  service_account_id  UUID NOT NULL REFERENCES service_accounts(id),
  subscriber_id       UUID NOT NULL REFERENCES subscribers(id),
  payment_method      payment_method NOT NULL DEFAULT 'CASH',
  amount_centavos     BIGINT NOT NULL,
  advance_centavos    BIGINT NOT NULL DEFAULT 0,
  reference_number    VARCHAR(100),
  payment_date        DATE NOT NULL,
  received_by         TEXT NOT NULL,
  collection_area_id  UUID,
  remittance_id       UUID,
  voided_at           TIMESTAMPTZ,
  voided_by           TEXT,
  void_reason         TEXT,
  notes               TEXT,
  posted_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT payment_amounts_valid CHECK (
    amount_centavos > 0
    AND advance_centavos >= 0
  )
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id         UUID NOT NULL REFERENCES payments(id),
  invoice_id         UUID NOT NULL REFERENCES invoices(id),
  allocated_centavos BIGINT NOT NULL,
  allocated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT allocation_positive CHECK (allocated_centavos > 0)
);

CREATE TABLE IF NOT EXISTS penalty_configurations (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                        VARCHAR(100) NOT NULL,
  surcharge_rate_basis_points INTEGER NOT NULL DEFAULT 500,
  grace_period_days           INTEGER NOT NULL DEFAULT 7,
  is_default                  BOOLEAN NOT NULL DEFAULT false,
  is_active                   BOOLEAN NOT NULL DEFAULT true,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS remittances (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  remittance_number VARCHAR(30) NOT NULL UNIQUE,
  collector_id      UUID NOT NULL REFERENCES users(id),
  collection_date   DATE NOT NULL,
  expected_centavos BIGINT NOT NULL,
  actual_centavos   BIGINT,
  short_centavos    BIGINT,
  over_centavos     BIGINT,
  status            remittance_status NOT NULL DEFAULT 'OPEN',
  submitted_at      TIMESTAMPTZ,
  verified_at       TIMESTAMPTZ,
  verified_by       TEXT,
  notes             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS advance_balance (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_account_id UUID NOT NULL UNIQUE REFERENCES service_accounts(id),
  balance_centavos   BIGINT NOT NULL DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =============================================
-- INDEXES
-- =============================================
CREATE INDEX IF NOT EXISTS idx_subscribers_account_number ON subscribers(account_number);
CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_subscribers_collection_area ON subscribers(collection_area_id);
CREATE INDEX IF NOT EXISTS idx_service_accounts_subscriber ON service_accounts(subscriber_id);
CREATE INDEX IF NOT EXISTS idx_service_accounts_status ON service_accounts(status);
CREATE INDEX IF NOT EXISTS idx_invoices_service_account ON invoices(service_account_id);
CREATE INDEX IF NOT EXISTS idx_invoices_subscriber ON invoices(subscriber_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_due_date ON invoices(due_date);
CREATE INDEX IF NOT EXISTS idx_payments_service_account ON payments(service_account_id);
CREATE INDEX IF NOT EXISTS idx_payments_payment_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_payments_remittance ON payments(remittance_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_invoice ON payment_allocations(invoice_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
