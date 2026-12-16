-- Year start (STU-14; D64). One row per run that moves students from one school year into the
-- next, in batches of 200. A run can be continued after a failure; a student who already has a
-- class in the new year is never given a second one. Students left out (no decision yet, summer
-- school not finished, no next class) are listed in `skipped` and picked up by a later run.
-- New table only: no existing data is changed.

CREATE TYPE year_start_status AS ENUM ('running', 'done');

CREATE TABLE year_starts (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  from_year_id uuid NOT NULL,
  to_year_id uuid NOT NULL,
  status year_start_status NOT NULL DEFAULT 'running',
  sections jsonb NOT NULL DEFAULT '{}',   -- class id → section id chosen for the new year
  total integer NOT NULL DEFAULT 0,
  moved integer NOT NULL DEFAULT 0,       -- promoted or repeating, with a class in the new year
  graduated integer NOT NULL DEFAULT 0,
  left_school integer NOT NULL DEFAULT 0, -- not to return
  skipped jsonb NOT NULL DEFAULT '[]',    -- [{ studentId, reason }]
  started_by uuid NOT NULL REFERENCES users(id),
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (from_year_id <> to_year_id),
  FOREIGN KEY (school_id, from_year_id) REFERENCES academic_years(school_id, id),
  FOREIGN KEY (school_id, to_year_id) REFERENCES academic_years(school_id, id)
);
-- Only one run at a time per pair of years.
CREATE UNIQUE INDEX year_starts_one_running ON year_starts (school_id, from_year_id, to_year_id) WHERE status = 'running';

ALTER TABLE year_starts ENABLE ROW LEVEL SECURITY;
ALTER TABLE year_starts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON year_starts
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
CREATE TRIGGER year_starts_updated_at BEFORE UPDATE ON year_starts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE ON year_starts TO educore_app;
GRANT SELECT ON year_starts TO educore_readonly;
