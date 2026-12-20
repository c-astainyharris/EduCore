-- SMS delivery (COM-02, spec 13.1; D66). Two new tables, no existing data changed.
--
-- sms_message_events: the state history of each message (queued, sent, delivered, failed,
-- cancelled), with the provider's own word for it in `detail`. School data, so row-level
-- security applies like every school table.
--
-- sms_provider_refs: how a delivery report finds its message. A provider calls the webhook with
-- only its own message id, and no school is known yet. Row-level security is on and forced:
-- a row can be written only inside its own school, and read from anywhere, because it holds ids
-- only (provider, provider message id, school id, message id): no phone number, no text. The
-- API reads one row, then works inside that school as usual. Rows are never updated or deleted.

CREATE TABLE sms_message_events (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  sms_id uuid NOT NULL,
  status sms_status NOT NULL,
  provider text,
  detail text,
  at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, sms_id) REFERENCES sms_messages(school_id, id)
);
CREATE INDEX sms_message_events_sms_idx ON sms_message_events (school_id, sms_id, at);

ALTER TABLE sms_message_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_message_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sms_message_events
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());

GRANT SELECT, INSERT ON sms_message_events TO educore_app;
GRANT SELECT ON sms_message_events TO educore_readonly;

CREATE TABLE sms_provider_refs (
  provider text NOT NULL,
  provider_id text NOT NULL,
  school_id uuid NOT NULL REFERENCES schools(id),
  sms_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, provider_id)
);

ALTER TABLE sms_provider_refs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_provider_refs FORCE ROW LEVEL SECURITY;
CREATE POLICY ids_readable ON sms_provider_refs FOR SELECT USING (true);
CREATE POLICY own_school_insert ON sms_provider_refs FOR INSERT WITH CHECK (school_id = app_school_id());

GRANT SELECT, INSERT ON sms_provider_refs TO educore_app;
GRANT SELECT ON sms_provider_refs TO educore_readonly;
