ALTER TABLE roles ADD COLUMN code VARCHAR(50);
UPDATE roles
SET code = lower(regexp_replace(name, '[^a-zA-Z0-9]+', '_', 'g'))
WHERE code IS NULL;
ALTER TABLE roles ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX roles_code_unique ON roles(code);
ALTER TABLE roles ALTER COLUMN name TYPE VARCHAR(100);

ALTER TABLE permissions ADD COLUMN name VARCHAR(150);
UPDATE permissions SET name = key WHERE name IS NULL;
ALTER TABLE permissions ALTER COLUMN name SET NOT NULL;
UPDATE permissions SET module = 'general' WHERE module IS NULL;
ALTER TABLE permissions ALTER COLUMN module SET NOT NULL;

ALTER TABLE role_permissions
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE users RENAME COLUMN failed_login_count TO failed_login_attempts;
ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE user_roles
  ADD COLUMN assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE user_roles ADD COLUMN assigned_by TEXT;

ALTER TABLE sessions ADD COLUMN token_hash TEXT;
UPDATE sessions
SET token_hash = 'invalidated-by-schema-migration-' || id::text,
    is_revoked = true
WHERE token_hash IS NULL;
ALTER TABLE sessions ALTER COLUMN token_hash SET NOT NULL;
ALTER TABLE sessions ADD COLUMN ip_address VARCHAR(45);
ALTER TABLE sessions ADD COLUMN user_agent TEXT;
ALTER TABLE sessions
  ADD COLUMN last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE audit_logs ADD COLUMN actor_id UUID;
ALTER TABLE audit_logs
  ADD COLUMN actor_username VARCHAR(50) NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE audit_logs ADD COLUMN reason TEXT;
ALTER TABLE audit_logs ADD COLUMN old_values JSONB;
ALTER TABLE audit_logs ADD COLUMN new_values JSONB;
ALTER TABLE audit_logs ADD COLUMN user_agent TEXT;