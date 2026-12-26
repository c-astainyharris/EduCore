-- Full data export (EXP-01, EXP-02): a request row per export. The worker builds the ZIP,
-- keeps it as a generated file, and the requester downloads it once within 24 hours.
-- status: queued -> ready | failed. downloaded_at makes the download single use;
-- expires_at ends it after 24 hours. Rows are never deleted by the app.

CREATE TABLE data_exports (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'queued',
  file_id uuid,
  error text,
  expires_at timestamptz,
  downloaded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CONSTRAINT data_exports_status CHECK (status IN ('queued', 'ready', 'failed')),
  FOREIGN KEY (school_id, file_id) REFERENCES files (school_id, id)
);
CREATE INDEX data_exports_school_idx ON data_exports (school_id, requested_by, created_at DESC);
ALTER TABLE data_exports ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_exports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON data_exports
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
CREATE TRIGGER data_exports_updated_at BEFORE UPDATE ON data_exports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON data_exports TO educore_app;
REVOKE DELETE ON data_exports FROM educore_app;
GRANT SELECT ON data_exports TO educore_readonly;
