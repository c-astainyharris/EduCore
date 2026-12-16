-- Summer school marks (D62). A student whose promotion decision is "conditional" goes to summer
-- school in the subjects listed on the decision; the school enters one mark per subject here.
-- Passing every subject promotes the student; failing any means the student repeats. Marks are
-- never deleted by the app; correcting one replaces it and is audited.
-- New table only: no existing data is changed.

CREATE TABLE summer_school_results (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  year_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  score numeric(5,2) NOT NULL CHECK (score >= 0 AND score <= 100),
  entered_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (student_id, year_id, subject_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students(school_id, id),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years(school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects(school_id, id)
);

ALTER TABLE summer_school_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE summer_school_results FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON summer_school_results
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
CREATE TRIGGER summer_school_results_updated_at BEFORE UPDATE ON summer_school_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();

GRANT SELECT, INSERT, UPDATE ON summer_school_results TO educore_app;
GRANT SELECT ON summer_school_results TO educore_readonly;
