ALTER TABLE calendar_events
  ADD COLUMN IF NOT EXISTS audience varchar(50),
  ADD COLUMN IF NOT EXISTS class_id uuid,
  ADD COLUMN IF NOT EXISTS section_id uuid,
  ADD COLUMN IF NOT EXISTS recurrence_rule varchar(20);

CREATE INDEX IF NOT EXISTS idx_calendar_events_audience ON calendar_events(school_id, audience);
CREATE INDEX IF NOT EXISTS idx_calendar_events_class_section ON calendar_events(school_id, class_id, section_id);
