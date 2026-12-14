ALTER TYPE remittance_status ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
ALTER TYPE remittance_status ADD VALUE IF NOT EXISTS 'REMITTED';
ALTER TYPE remittance_status ADD VALUE IF NOT EXISTS 'RECONCILED';
ALTER TYPE remittance_status ADD VALUE IF NOT EXISTS 'CLOSED';

ALTER TABLE remittances ADD COLUMN dispatched_at TIMESTAMPTZ;
ALTER TABLE remittances ADD COLUMN reconciled_at TIMESTAMPTZ;
ALTER TABLE remittances ADD COLUMN closed_at TIMESTAMPTZ;
ALTER TABLE remittances ADD COLUMN closed_by TEXT;

CREATE TABLE collection_batch_items (
  batch_id UUID NOT NULL REFERENCES remittances(id),
  service_account_id UUID NOT NULL REFERENCES service_accounts(id),
  route_position INTEGER NOT NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (batch_id, service_account_id)
);

CREATE TABLE collection_batch_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES remittances(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  performed_by TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);