-- Support access (PLAT-04, PLAT-05; D71). A super-admin's session can be inside a school only
-- through an approved support grant; the session records which grant. Column added, nullable;
-- nothing existing changes.
ALTER TABLE sessions ADD COLUMN support_grant_id uuid REFERENCES support_grants(id);

-- A school's grants, newest first, for the owner's list and the platform list.
CREATE INDEX support_grants_school_idx ON support_grants (school_id, created_at DESC);
-- Audit query by grant (PLAT-05).
CREATE INDEX audit_logs_support_grant_idx ON audit_logs (support_grant_id) WHERE support_grant_id IS NOT NULL;

-- Ends: who ended a grant early, and why (the owner, or the super-admin leaving for good).
ALTER TABLE support_grants ADD COLUMN revoked_by uuid REFERENCES users(id);
ALTER TABLE support_grants ADD COLUMN hours int CHECK (hours BETWEEN 1 AND 72);
