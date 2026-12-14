UPDATE users SET is_active = (status = 'ACTIVE');
UPDATE audit_logs
SET actor_username = username
WHERE username IS NOT NULL AND actor_username = 'SYSTEM';