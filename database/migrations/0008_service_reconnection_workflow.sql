CREATE TYPE reconnection_request_status AS ENUM ('REQUESTED', 'ASSIGNED', 'COMPLETED');

CREATE TABLE service_reconnection_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_account_id UUID NOT NULL REFERENCES service_accounts(id),
  qualifying_payment_id UUID NOT NULL REFERENCES payments(id),
  request_reason TEXT NOT NULL,
  status reconnection_request_status NOT NULL DEFAULT 'REQUESTED',
  requested_by UUID NOT NULL REFERENCES users(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  assigned_technician_id UUID REFERENCES users(id),
  assigned_by UUID REFERENCES users(id),
  assigned_at TIMESTAMPTZ,
  completion_notes TEXT,
  completed_by UUID REFERENCES users(id),
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX service_reconnection_requests_one_open_per_account
  ON service_reconnection_requests(service_account_id)
  WHERE status IN ('REQUESTED', 'ASSIGNED');

CREATE INDEX service_reconnection_requests_status_requested
  ON service_reconnection_requests(status, requested_at DESC);
