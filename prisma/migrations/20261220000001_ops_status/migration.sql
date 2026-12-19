-- Operations status (spec 18.4; D68). One row per signal: the worker's heartbeat, the last nightly
-- backup, the last restore test. The monitoring check reads it. It holds no school data (no
-- school_id, no names), so it is outside row-level security. New table only; nothing changed.
CREATE TABLE ops_status (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{1,60}$'),
  at timestamptz NOT NULL,
  ok boolean NOT NULL DEFAULT true,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb
);

GRANT SELECT, INSERT, UPDATE ON ops_status TO educore_app;
GRANT SELECT ON ops_status TO educore_readonly;
