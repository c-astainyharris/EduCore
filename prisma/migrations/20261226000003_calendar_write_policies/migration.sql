DROP POLICY IF EXISTS calendar_events_create ON calendar_events;
DROP POLICY IF EXISTS calendar_events_update ON calendar_events;
DROP POLICY IF EXISTS calendar_events_delete ON calendar_events;

CREATE POLICY calendar_events_create ON calendar_events
  FOR INSERT
  WITH CHECK (school_id = app_school_id());

CREATE POLICY calendar_events_update ON calendar_events
  FOR UPDATE
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());

CREATE POLICY calendar_events_delete ON calendar_events
  FOR DELETE
  USING (school_id = app_school_id());
