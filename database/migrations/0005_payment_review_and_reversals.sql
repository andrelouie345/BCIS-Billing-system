CREATE TYPE gcash_proof_status AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED');

CREATE TABLE gcash_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_account_id UUID NOT NULL REFERENCES service_accounts(id),
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  reference_number VARCHAR(100) NOT NULL,
  evidence_key VARCHAR(100) NOT NULL UNIQUE,
  content_type VARCHAR(100) NOT NULL,
  status gcash_proof_status NOT NULL DEFAULT 'PENDING_VERIFICATION',
  submitted_by TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  review_reason TEXT,
  payment_id UUID REFERENCES payments(id)
);

CREATE TABLE payment_reversals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id),
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  reason TEXT NOT NULL,
  reversed_by TEXT NOT NULL,
  reversed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX payments_gcash_reference_unique
  ON payments (LOWER(reference_number))
  WHERE payment_method = 'GCASH' AND reference_number IS NOT NULL AND voided_at IS NULL;