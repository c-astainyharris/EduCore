-- In-app notices (the bell in the top bar): one row per person per notice. Written by the
-- same transaction as the event that caused it, so a notice never exists without its change.
-- Read state is per person; rows are never deleted by the app (REVOKE DELETE).

CREATE TABLE notices (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  user_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
CREATE INDEX notices_user_idx ON notices (school_id, user_id, created_at DESC);
ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE notices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON notices
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
CREATE TRIGGER notices_updated_at BEFORE UPDATE ON notices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON notices TO educore_app;
REVOKE DELETE ON notices FROM educore_app;
GRANT SELECT ON notices TO educore_readonly;
