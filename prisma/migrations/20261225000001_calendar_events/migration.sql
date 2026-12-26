-- Calendar events for school activities, meetings, deadlines, etc.
CREATE TABLE calendar_events (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  title varchar(255) NOT NULL,
  description text,
  category varchar(50) NOT NULL DEFAULT 'general', -- academic, exam, holiday, meeting, deadline, event, other
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_time time,
  end_time time,
  location varchar(255),
  all_day boolean NOT NULL DEFAULT false,
  is_public boolean NOT NULL DEFAULT true, -- visible to parents/students
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(school_id, id)
);

CREATE INDEX idx_calendar_events_school_dates ON calendar_events(school_id, start_date, end_date);
CREATE INDEX idx_calendar_events_category ON calendar_events(school_id, category);
CREATE TRIGGER calendar_events_updated_at BEFORE UPDATE ON calendar_events FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON calendar_events
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());

-- Public events can be read by authenticated users in the school
CREATE POLICY calendar_events_read_public ON calendar_events
  FOR SELECT
  USING (school_id = app_school_id() AND is_public = true);

-- Private events can be read by staff with academic.setup permission
CREATE POLICY calendar_events_read_private ON calendar_events
  FOR SELECT
  USING (
    school_id = app_school_id() AND
    (is_public = true OR EXISTS (
      SELECT 1 FROM school_memberships sm
      WHERE sm.school_id = calendar_events.school_id
        AND sm.user_id = app_user_id()
        AND sm.status = 'active'
        AND EXISTS (
          SELECT 1 FROM membership_roles mr
          JOIN roles r ON r.id = mr.role_id
          WHERE mr.membership_id = sm.id
          AND r.code IN ('owner', 'principal', 'vice_principal', 'teacher', 'registrar', 'finance_officer')
        )
    ))
  );

-- Staff with academic.setup can create events
CREATE POLICY calendar_events_create ON calendar_events
  FOR INSERT
  WITH CHECK (
    school_id = app_school_id() AND
    EXISTS (
      SELECT 1 FROM school_memberships sm
      WHERE sm.school_id = calendar_events.school_id
        AND sm.user_id = app_user_id()
        AND sm.status = 'active'
        AND EXISTS (
          SELECT 1 FROM membership_roles mr
          JOIN roles r ON r.id = mr.role_id
          WHERE mr.membership_id = sm.id
          AND r.code IN ('owner', 'principal', 'vice_principal')
        )
    )
  );

-- Staff with academic.setup can update events
CREATE POLICY calendar_events_update ON calendar_events
  FOR UPDATE
  USING (
    school_id = app_school_id() AND
    EXISTS (
      SELECT 1 FROM school_memberships sm
      WHERE sm.school_id = calendar_events.school_id
        AND sm.user_id = app_user_id()
        AND sm.status = 'active'
        AND EXISTS (
          SELECT 1 FROM membership_roles mr
          JOIN roles r ON r.id = mr.role_id
          WHERE mr.membership_id = sm.id
          AND r.code IN ('owner', 'principal', 'vice_principal')
        )
    )
  );

-- Staff with academic.setup can delete events
CREATE POLICY calendar_events_delete ON calendar_events
  FOR DELETE
  USING (
    school_id = app_school_id() AND
    EXISTS (
      SELECT 1 FROM school_memberships sm
      WHERE sm.school_id = calendar_events.school_id
        AND sm.user_id = app_user_id()
        AND sm.status = 'active'
        AND EXISTS (
          SELECT 1 FROM membership_roles mr
          JOIN roles r ON r.id = mr.role_id
          WHERE mr.membership_id = sm.id
          AND r.code IN ('owner', 'principal', 'vice_principal')
        )
    )
  );
