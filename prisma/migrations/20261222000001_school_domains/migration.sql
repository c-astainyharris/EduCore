-- School web addresses and sign-in branding (D72; docs/domain-management.md).
-- Adds two tables, one nullable column and a back-fill function. Nothing existing is changed or
-- removed: no school, user, membership, session or other record is altered.

CREATE TYPE school_domain_kind AS ENUM ('subdomain', 'custom');
CREATE TYPE school_domain_status AS ENUM ('active', 'disabled', 'retired', 'pending');
CREATE TYPE login_template AS ENUM ('classic', 'split', 'banner');

-- One row per address. Subdomains have a label (<label>.<SCHOOL_BASE_DOMAIN>, so the base domain
-- can differ between staging and production without rewriting data); custom domains (later
-- release) have a full hostname. Read before any school is known, so no RLS (like support_grants);
-- written only by EduCore team routes. Never deleted.
CREATE TABLE school_domains (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  kind school_domain_kind NOT NULL,
  label text,
  hostname text,
  status school_domain_status NOT NULL DEFAULT 'active',
  is_primary boolean NOT NULL DEFAULT false,
  verification_token_hash varchar(64),
  verified_at timestamptz,
  disabled_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_domains_shape CHECK (
    (kind = 'subdomain' AND label IS NOT NULL AND hostname IS NULL)
    OR (kind = 'custom' AND hostname IS NOT NULL AND label IS NULL)
  ),
  CONSTRAINT school_domains_label_format CHECK (
    label IS NULL OR (
      label ~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$' AND substr(label, 3, 2) <> '--'
    )
  ),
  CONSTRAINT school_domains_hostname_format CHECK (
    hostname IS NULL OR (hostname = lower(hostname) AND length(hostname) <= 253
      AND hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
  ),
  -- Release 1 lock: a custom domain may be recorded but never switched on. A later migration
  -- lifts this when custom domains are released (docs/domain-management.md section 11).
  CONSTRAINT school_domains_custom_not_released CHECK (NOT (kind = 'custom' AND status = 'active')),
  CONSTRAINT school_domains_primary_is_subdomain CHECK (NOT is_primary OR kind = 'subdomain')
);
-- A label is never reused, even after it is retired.
CREATE UNIQUE INDEX school_domains_label_key ON school_domains (label) WHERE kind = 'subdomain';
CREATE UNIQUE INDEX school_domains_hostname_key ON school_domains (hostname) WHERE kind = 'custom';
-- At most one working main address per school.
CREATE UNIQUE INDEX school_domains_one_primary ON school_domains (school_id) WHERE is_primary AND status = 'active';
CREATE INDEX school_domains_school_idx ON school_domains (school_id);
CREATE TRIGGER school_domains_updated_at BEFORE UPDATE ON school_domains FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON school_domains TO educore_app;
REVOKE DELETE ON school_domains FROM educore_app;
GRANT SELECT ON school_domains TO educore_readonly;

-- The school's choices for its sign-in page. Only approved values (no HTML, CSS or script).
-- Name, motto and logo stay on schools (name, motto, logo_file_id).
CREATE TABLE school_branding (
  school_id uuid PRIMARY KEY REFERENCES schools(id),
  template login_template NOT NULL DEFAULT 'classic',
  color text NOT NULL DEFAULT 'green'
    CHECK (color IN ('green', 'blue', 'navy', 'maroon', 'purple', 'teal', 'brown', 'charcoal')),
  welcome_title varchar(60),
  welcome_message varchar(300),
  show_motto boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES users(id)
);
ALTER TABLE school_branding ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_branding FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON school_branding
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
CREATE TRIGGER school_branding_updated_at BEFORE UPDATE ON school_branding FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE ON school_branding TO educore_app;
REVOKE DELETE ON school_branding FROM educore_app;
GRANT SELECT ON school_branding TO educore_readonly;

-- The school whose address made the session; NULL for the platform address. Existing sessions
-- stay NULL: they keep working on the platform address only.
ALTER TABLE sessions ADD COLUMN site_school_id uuid REFERENCES schools(id);

-- Back-fill: give each school with no working main subdomain its code in lower case, when that is
-- a valid, unreserved and free label. Reports every school it could not do, with the reason.
-- Safe to run again. Keep the reserved list equal to packages/shared/src/domains.ts.
CREATE FUNCTION backfill_school_subdomains()
RETURNS TABLE (school_id uuid, school_code text, label text, outcome text)
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  l text;
  reserved text[] := ARRAY['www','app','api','admin','platform','status','staging','dev','test',
    'demo','mail','smtp','imap','pop','ftp','ns1','ns2','cdn','static','assets','files','help',
    'support','docs','blog','login','signin','auth','portal','billing','educore','root',
    'internal','m','monitor'];
BEGIN
  FOR r IN
    SELECT s.id, s.code FROM schools s
    WHERE NOT EXISTS (
      SELECT 1 FROM school_domains d
      WHERE d.school_id = s.id AND d.kind = 'subdomain' AND d.is_primary AND d.status = 'active')
    ORDER BY s.created_at, s.id
  LOOP
    l := lower(r.code);
    school_id := r.id; school_code := r.code; label := l;
    IF NOT (l ~ '^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$' AND substr(l, 3, 2) <> '--') THEN
      outcome := 'invalid';
    ELSIF l = ANY (reserved) THEN
      outcome := 'reserved';
    ELSIF EXISTS (SELECT 1 FROM school_domains d WHERE d.kind = 'subdomain' AND d.label = l) THEN
      outcome := 'taken';
    ELSE
      INSERT INTO school_domains (id, school_id, kind, label, status, is_primary)
      VALUES (gen_random_uuid(), r.id, 'subdomain', l, 'active', true);
      outcome := 'created';
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION backfill_school_subdomains() FROM PUBLIC;

-- Run once now. Schools it could not do are listed by `pnpm ops:domains-report`.
SELECT count(*) FROM backfill_school_subdomains();
