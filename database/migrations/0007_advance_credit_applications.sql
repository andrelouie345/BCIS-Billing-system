CREATE TABLE advance_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  advance_balance_id UUID NOT NULL REFERENCES advance_balance(id),
  invoice_id UUID NOT NULL REFERENCES invoices(id),
  amount_centavos BIGINT NOT NULL CHECK (amount_centavos > 0),
  applied_by TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);