-- One-time codes for staff accounts (STF-01, STF-02, AUTH-07).
-- A "setup" code lets a new staff member choose a password; a "reset" code lets a staff member
-- who forgot theirs choose a new one. Only a peppered SHA-256 of the code is stored.
--
-- Codes belong to a person (users is global), and are redeemed before anyone is signed in, so
-- this table follows `sessions`: no row-level security, and the school that issued the code is
-- kept as `issued_school_id` for the record.

CREATE TYPE account_code_purpose AS ENUM ('setup', 'reset');

CREATE TABLE account_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  issued_school_id uuid NOT NULL REFERENCES schools(id),
  purpose account_code_purpose NOT NULL,
  code_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  used_at timestamptz,
  revoked_at timestamptz,
  issued_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- At most one open code per person: issuing a new one closes the old one first.
CREATE UNIQUE INDEX account_codes_one_open_per_user
  ON account_codes (user_id) WHERE used_at IS NULL AND revoked_at IS NULL;

-- The app may read, create and close codes, never delete them (they are part of the record).
GRANT SELECT, INSERT, UPDATE ON account_codes TO educore_app;
REVOKE DELETE ON account_codes FROM educore_app;
GRANT SELECT ON account_codes TO educore_readonly;
