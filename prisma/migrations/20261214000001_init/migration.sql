-- EduCore Liberia initial schema (spec v4.2, Section 14).
-- SQL is the source of truth. Prisma's schema is generated from the database
-- (pnpm db:schema:sync). Never run `prisma migrate dev`; write migrations by hand.

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Immutable wrapper so unaccent can be used in a generated column.
CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent', $1) $$;

-- Enums
CREATE TYPE school_status AS ENUM ('active', 'suspended', 'closed');
CREATE TYPE user_status AS ENUM ('active', 'disabled');
CREATE TYPE session_state AS ENUM ('mfa_pending', 'active');
CREATE TYPE membership_status AS ENUM ('active', 'disabled');
CREATE TYPE role_kind AS ENUM ('system', 'builtin', 'school');
CREATE TYPE feature_state AS ENUM ('on', 'read_only', 'off');
CREATE TYPE year_status AS ENUM ('planned', 'current', 'closed');
CREATE TYPE stage AS ENUM ('nursery', 'kindergarten', 'elementary', 'junior_high', 'senior_high');
CREATE TYPE grading_kind AS ENUM ('number', 'rating');
CREATE TYPE subject_kind AS ENUM ('subject', 'skill_area');
CREATE TYPE sex AS ENUM ('female', 'male');
CREATE TYPE student_status AS ENUM ('active', 'transferred', 'withdrawn', 'graduated', 'deceased');
CREATE TYPE admission_status AS ENUM ('draft', 'submitted', 'incomplete', 'approved', 'rejected');
CREATE TYPE enrollment_status AS ENUM ('active', 'transferred', 'withdrawn', 'completed');
CREATE TYPE promotion_decision AS ENUM ('promote', 'conditional', 'repeat', 'graduate', 'not_to_return');
CREATE TYPE attendance_status AS ENUM ('present', 'absent', 'late', 'excused');
CREATE TYPE gradesheet_type AS ENUM ('period', 'exam', 'rating');
CREATE TYPE gradesheet_status AS ENUM ('draft', 'submitted', 'returned', 'released');
CREATE TYPE score_flag AS ENUM ('absent', 'excused');
CREATE TYPE result_scope AS ENUM ('period', 'semester', 'year');
CREATE TYPE result_source AS ENUM ('own', 'transfer');
CREATE TYPE request_status AS ENUM ('requested', 'approved', 'rejected');
CREATE TYPE currency_code AS ENUM ('LRD', 'USD');
CREATE TYPE payment_method AS ENUM ('cash', 'bank_deposit', 'mobile_money', 'other');
CREATE TYPE payment_status AS ENUM ('unverified', 'verified', 'reversed');
CREATE TYPE invoice_status AS ENUM ('issued', 'partly_paid', 'paid', 'void');
CREATE TYPE day_close_line_kind AS ENUM ('payments', 'cancellations', 'late_cancellations');
CREATE TYPE sms_status AS ENUM ('queued', 'sent', 'delivered', 'failed', 'cancelled');
CREATE TYPE portal_invite_kind AS ENUM ('parent', 'student');
CREATE TYPE transfer_scope AS ENUM ('period', 'exam');
CREATE TYPE report_card_kind AS ENUM ('number', 'rating');
CREATE TYPE counter_kind AS ENUM ('admission', 'invoice', 'receipt', 'report_card');

-- ===== Platform (global, no RLS) =====
CREATE TABLE schools (
  id uuid PRIMARY KEY,
  code varchar(8) NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{3,8}$'),
  name text NOT NULL,
  county text NOT NULL,
  district text NOT NULL,
  moe_registration_no text,
  currencies currency_code[] NOT NULL DEFAULT ARRAY['LRD','USD']::currency_code[],
  timezone text NOT NULL DEFAULT 'Africa/Monrovia',
  status school_status NOT NULL DEFAULT 'active',
  plan_code text,
  address text,
  phone text,
  email text,
  motto text,
  logo_file_id uuid,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY,
  phone varchar(16),
  email text,
  student_number varchar(40),
  full_name text NOT NULL,
  password_hash text,
  mfa_secret_enc text,
  mfa_enabled boolean NOT NULL DEFAULT false,
  is_super_admin boolean NOT NULL DEFAULT false,
  status user_status NOT NULL DEFAULT 'active',
  failed_attempts integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (phone IS NOT NULL OR student_number IS NOT NULL OR email IS NOT NULL),
  CHECK (phone IS NULL OR phone ~ '^\+[0-9]{8,15}$')
);

CREATE UNIQUE INDEX users_phone_key ON users (phone) WHERE phone IS NOT NULL;
CREATE UNIQUE INDEX users_email_key ON users (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX users_student_number_key ON users (student_number) WHERE student_number IS NOT NULL;

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  id_hash varchar(64) NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id),
  active_school_id uuid REFERENCES schools(id),
  state session_state NOT NULL DEFAULT 'active',
  mfa_verified boolean NOT NULL DEFAULT false,
  csrf_token varchar(64) NOT NULL,
  is_portal boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  ip text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_live_idx ON sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE mfa_recovery_codes (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  code_hash varchar(64) NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE support_grants (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  admin_user_id uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL,
  approved_by uuid REFERENCES users(id),
  starts_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at <= starts_at + interval '72 hours')
);

CREATE TABLE plans (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE plan_features (
  id uuid PRIMARY KEY,
  plan_id uuid NOT NULL REFERENCES plans(id),
  feature text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_id, feature)
);

CREATE TABLE platform_audit_logs (
  id uuid PRIMARY KEY,
  admin_user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL,
  school_id uuid REFERENCES schools(id),
  target text,
  reason text,
  diff jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE rate_limits (
  key text NOT NULL,
  window_start timestamptz NOT NULL,
  count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_start)
);

-- ===== Features and identity (school-owned, RLS) =====
CREATE TABLE school_features (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  feature text NOT NULL,
  state feature_state NOT NULL DEFAULT 'off',
  until date,
  reason text NOT NULL DEFAULT '',
  changed_by uuid,
  changed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, feature)
);

CREATE TABLE school_memberships (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  user_id uuid NOT NULL REFERENCES users(id),
  display_name text NOT NULL,
  status membership_status NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, user_id)
);

CREATE INDEX school_memberships_user_idx ON school_memberships (user_id);

CREATE TABLE roles (
  id uuid PRIMARY KEY,
  school_id uuid REFERENCES schools(id),
  code text,
  kind role_kind NOT NULL,
  name text NOT NULL,
  description text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'school') = (school_id IS NOT NULL)),
  CHECK (kind = 'school' OR code IS NOT NULL)
);
CREATE UNIQUE INDEX roles_code_key ON roles (code) WHERE school_id IS NULL;
CREATE UNIQUE INDEX roles_school_name_key ON roles (school_id, lower(name)) WHERE school_id IS NOT NULL;

CREATE TABLE role_permissions (
  id uuid PRIMARY KEY,
  school_id uuid REFERENCES schools(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  permission text NOT NULL,
  scope text NOT NULL DEFAULT 'all' CHECK (scope IN ('all','own','billing','linked','self')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (role_id, permission)
);

CREATE TABLE school_role_labels (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  role_id uuid NOT NULL REFERENCES roles(id),
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, role_id)
);

CREATE TABLE membership_roles (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  membership_id uuid NOT NULL,
  role_id uuid NOT NULL REFERENCES roles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (membership_id, role_id),
  FOREIGN KEY (school_id, membership_id) REFERENCES school_memberships (school_id, id)
);

CREATE TABLE delegations (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  from_membership_id uuid NOT NULL,
  to_membership_id uuid NOT NULL,
  scope text[] NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  granted_by uuid NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (ends_on >= starts_on AND ends_on - starts_on <= 90),
  FOREIGN KEY (school_id, from_membership_id) REFERENCES school_memberships (school_id, id),
  FOREIGN KEY (school_id, to_membership_id) REFERENCES school_memberships (school_id, id)
);

CREATE TABLE document_counters (
  school_id uuid NOT NULL REFERENCES schools(id),
  kind counter_kind NOT NULL,
  scope_key text NOT NULL DEFAULT '',
  next_value integer NOT NULL DEFAULT 1,
  PRIMARY KEY (school_id, kind, scope_key)
);

-- ===== Academic structure =====
CREATE TABLE academic_years (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status year_status NOT NULL DEFAULT 'planned',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (ends_on > starts_on),
  EXCLUDE USING gist (school_id WITH =, daterange(starts_on, ends_on, '[]') WITH &&)
);

CREATE UNIQUE INDEX academic_years_one_current ON academic_years (school_id) WHERE status = 'current';

CREATE TABLE semesters (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  year_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 4),
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  exam_starts_on date,
  exam_ends_on date,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (year_id, sequence),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id)
);

CREATE TABLE marking_periods (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  semester_id uuid NOT NULL,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 6),
  name text NOT NULL,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (semester_id, sequence),
  FOREIGN KEY (school_id, semester_id) REFERENCES semesters (school_id, id)
);

CREATE TABLE calendar_days_off (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  year_id uuid NOT NULL,
  date date NOT NULL,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (year_id, date),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id)
);

CREATE TABLE levels (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  name text NOT NULL,
  stage stage NOT NULL,
  sequence integer NOT NULL,
  grading_kind grading_kind NOT NULL,
  student_sign_in boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE UNIQUE INDEX levels_name_key ON levels (school_id, lower(name));

CREATE TABLE classes (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  level_id uuid NOT NULL,
  name text NOT NULL,
  sequence integer NOT NULL,
  next_class_id uuid,
  is_graduating boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, level_id) REFERENCES levels (school_id, id)
);

CREATE UNIQUE INDEX classes_name_key ON classes (level_id, lower(name));

CREATE TABLE sections (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  class_id uuid NOT NULL,
  name text NOT NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id)
);

CREATE UNIQUE INDEX sections_name_key ON sections (class_id, lower(name));

CREATE TABLE subjects (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  code varchar(12) NOT NULL,
  name text NOT NULL,
  kind subject_kind NOT NULL DEFAULT 'subject',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, code)
);

CREATE TABLE class_subjects (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  class_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  is_core boolean NOT NULL DEFAULT true,
  sequence integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (class_id, subject_id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects (school_id, id)
);

CREATE TABLE teacher_assignments (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  year_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  section_id uuid NOT NULL,
  subject_id uuid,
  is_class_teacher boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id),
  FOREIGN KEY (school_id, membership_id) REFERENCES school_memberships (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES sections (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects (school_id, id)
);

CREATE UNIQUE INDEX teacher_assignments_subject_key ON teacher_assignments (year_id, section_id, subject_id) WHERE subject_id IS NOT NULL;
CREATE UNIQUE INDEX teacher_assignments_class_teacher_key ON teacher_assignments (year_id, section_id) WHERE is_class_teacher;

CREATE TABLE grading_schemes (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  level_id uuid NOT NULL,
  version integer NOT NULL,
  kind grading_kind NOT NULL,
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (level_id, version),
  FOREIGN KEY (school_id, level_id) REFERENCES levels (school_id, id)
);

-- ===== Students =====
CREATE TABLE files (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  storage_key text NOT NULL,
  mime text NOT NULL,
  size integer NOT NULL CHECK (size > 0),
  sha256 varchar(64) NOT NULL,
  scan_status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE students (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  admission_number varchar(40) NOT NULL,
  first_name text NOT NULL,
  middle_name text,
  last_name text NOT NULL,
  search_name text GENERATED ALWAYS AS (lower(immutable_unaccent(first_name || ' ' || coalesce(middle_name, '') || ' ' || last_name))) STORED,
  date_of_birth date NOT NULL,
  sex sex NOT NULL,
  nationality text,
  status student_status NOT NULL DEFAULT 'active',
  left_on date,
  photo_file_id uuid,
  photo_consent_at timestamptz,
  user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, admission_number)
);

CREATE UNIQUE INDEX students_user_key ON students (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX students_search_trgm ON students USING gin (search_name gin_trgm_ops);

CREATE TABLE guardians (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  full_name text NOT NULL,
  phone varchar(16) NOT NULL,
  alt_phone varchar(16),
  sms_opt_out boolean NOT NULL DEFAULT false,
  user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE INDEX guardians_phone_idx ON guardians (school_id, phone);
CREATE INDEX guardians_user_idx ON guardians (user_id);

CREATE TABLE student_guardians (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  guardian_id uuid NOT NULL,
  relationship text NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  verified_by uuid,
  verified_at timestamptz,
  revoked_at timestamptz,
  portal_access boolean NOT NULL DEFAULT true,
  portal_access_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, guardian_id) REFERENCES guardians (school_id, id)
);

CREATE UNIQUE INDEX student_guardians_live_key ON student_guardians (student_id, guardian_id) WHERE revoked_at IS NULL;
CREATE INDEX student_guardians_guardian_idx ON student_guardians (school_id, guardian_id);

CREATE TABLE admissions (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  applicant jsonb NOT NULL,
  applied_class_id uuid NOT NULL,
  status admission_status NOT NULL DEFAULT 'draft',
  reason text,
  student_id uuid,
  not_duplicate_confirmed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, applied_class_id) REFERENCES classes (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE enrollments (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  year_id uuid NOT NULL,
  section_id uuid NOT NULL,
  status enrollment_status NOT NULL DEFAULT 'active',
  starts_on date NOT NULL,
  ends_on date,
  end_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id),
  FOREIGN KEY (school_id, section_id) REFERENCES sections (school_id, id)
);

CREATE UNIQUE INDEX enrollments_one_active ON enrollments (student_id, year_id) WHERE status = 'active';
CREATE INDEX enrollments_section_idx ON enrollments (school_id, section_id, status);

CREATE TABLE promotion_decisions (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  year_id uuid NOT NULL,
  suggestion promotion_decision,
  decision promotion_decision NOT NULL,
  condition_subjects text[] NOT NULL DEFAULT '{}',
  reason text,
  decided_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (student_id, year_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id)
);

CREATE TABLE student_documents (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  type text NOT NULL,
  file_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, file_id) REFERENCES files (school_id, id)
);

CREATE TABLE student_transfers_out (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  enrollment_id uuid NOT NULL,
  reason text NOT NULL,
  destination_school text,
  left_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, enrollment_id) REFERENCES enrollments (school_id, id)
);

-- ===== Attendance =====
CREATE TABLE attendance_sessions (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  section_id uuid NOT NULL,
  date date NOT NULL,
  version integer NOT NULL DEFAULT 1,
  submitted_by uuid NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  captured_at timestamptz,
  first_applied_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (section_id, date),
  FOREIGN KEY (school_id, section_id) REFERENCES sections (school_id, id)
);

CREATE INDEX attendance_sessions_date_idx ON attendance_sessions (school_id, date);

CREATE TABLE attendance_records (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  session_id uuid NOT NULL,
  student_id uuid NOT NULL,
  status attendance_status NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (session_id, student_id),
  FOREIGN KEY (school_id, session_id) REFERENCES attendance_sessions (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE idempotency_keys (
  school_id uuid NOT NULL REFERENCES schools(id),
  key uuid NOT NULL,
  user_id uuid NOT NULL,
  route text NOT NULL,
  request_hash varchar(64) NOT NULL,
  response jsonb NOT NULL,
  status_code integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, key)
);

-- ===== Grades =====
CREATE TABLE gradesheets (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  section_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  type gradesheet_type NOT NULL,
  period_id uuid,
  semester_id uuid,
  scheme_id uuid NOT NULL,
  teacher_membership_id uuid NOT NULL,
  teacher_user_id uuid NOT NULL,
  status gradesheet_status NOT NULL DEFAULT 'draft',
  released_by uuid,
  released_at timestamptz,
  self_approved boolean NOT NULL DEFAULT false,
  return_reason text,
  version integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK ((period_id IS NULL) <> (semester_id IS NULL)),
  CHECK (released_by IS NULL OR released_by <> teacher_user_id OR self_approved),
  FOREIGN KEY (school_id, section_id) REFERENCES sections (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects (school_id, id),
  FOREIGN KEY (school_id, period_id) REFERENCES marking_periods (school_id, id),
  FOREIGN KEY (school_id, semester_id) REFERENCES semesters (school_id, id),
  FOREIGN KEY (school_id, scheme_id) REFERENCES grading_schemes (school_id, id),
  FOREIGN KEY (school_id, teacher_membership_id) REFERENCES school_memberships (school_id, id)
);

CREATE UNIQUE INDEX gradesheets_unique_key ON gradesheets (section_id, subject_id, type, coalesce(period_id, semester_id));
CREATE INDEX gradesheets_section_status_idx ON gradesheets (school_id, section_id, status);

CREATE TABLE assessments (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  gradesheet_id uuid NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  given_on date,
  max_score numeric(7,2) NOT NULL CHECK (max_score > 0 AND max_score <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, gradesheet_id) REFERENCES gradesheets (school_id, id)
);

CREATE TABLE assessment_scores (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  assessment_id uuid NOT NULL,
  student_id uuid NOT NULL,
  score numeric(7,2),
  flag score_flag,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (assessment_id, student_id),
  CHECK ((score IS NULL) <> (flag IS NULL)),
  CHECK (score IS NULL OR score >= 0),
  FOREIGN KEY (school_id, assessment_id) REFERENCES assessments (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE gradesheet_ratings (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  gradesheet_id uuid NOT NULL,
  student_id uuid NOT NULL,
  item_key text NOT NULL,
  rating_code text,
  not_assessed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (gradesheet_id, student_id, item_key),
  CHECK ((rating_code IS NOT NULL) <> not_assessed),
  FOREIGN KEY (school_id, gradesheet_id) REFERENCES gradesheets (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE gradesheet_events (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  gradesheet_id uuid NOT NULL,
  action text NOT NULL,
  actor uuid NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, gradesheet_id) REFERENCES gradesheets (school_id, id)
);

CREATE TABLE transfer_grades (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  scope transfer_scope NOT NULL,
  scope_id uuid NOT NULL,
  value numeric(5,2) NOT NULL CHECK (value BETWEEN 0 AND 100),
  source_school text NOT NULL,
  file_id uuid,
  requested_by uuid NOT NULL,
  approved_by uuid,
  status request_status NOT NULL DEFAULT 'requested',
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects (school_id, id)
);

CREATE TABLE student_results (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  scope result_scope NOT NULL,
  scope_id uuid NOT NULL,
  value numeric(5,2),
  display integer,
  grade text,
  rank integer,
  scheme_id uuid NOT NULL,
  source result_source NOT NULL DEFAULT 'own',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (student_id, subject_id, scope, scope_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, subject_id) REFERENCES subjects (school_id, id)
);

CREATE TABLE corrections (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  gradesheet_id uuid NOT NULL,
  changes jsonb NOT NULL,
  reason text NOT NULL,
  requested_by uuid NOT NULL,
  approved_by uuid,
  status request_status NOT NULL DEFAULT 'requested',
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  FOREIGN KEY (school_id, gradesheet_id) REFERENCES gradesheets (school_id, id)
);

CREATE TABLE report_cards (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  scope result_scope NOT NULL,
  scope_id uuid NOT NULL,
  kind report_card_kind NOT NULL,
  version integer NOT NULL,
  reference text NOT NULL,
  snapshot jsonb NOT NULL,
  file_id uuid,
  released_at timestamptz NOT NULL,
  visible_from timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (student_id, scope, scope_id, version),
  UNIQUE (school_id, reference, version),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE comments (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  scope result_scope NOT NULL,
  scope_id uuid NOT NULL,
  author_membership_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('teacher','principal')),
  text text NOT NULL CHECK (length(text) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE student_period_marks (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  period_id uuid NOT NULL,
  conduct_code varchar(4),
  progress_code varchar(4),
  entered_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (student_id, period_id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, period_id) REFERENCES marking_periods (school_id, id)
);

-- ===== Finance =====
CREATE TABLE fee_structures (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  year_id uuid NOT NULL,
  level_id uuid,
  class_id uuid,
  currency currency_code NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK ((level_id IS NULL) <> (class_id IS NULL)),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id),
  FOREIGN KEY (school_id, level_id) REFERENCES levels (school_id, id),
  FOREIGN KEY (school_id, class_id) REFERENCES classes (school_id, id)
);

CREATE TABLE fee_items (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  structure_id uuid NOT NULL,
  name text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  due_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, structure_id) REFERENCES fee_structures (school_id, id)
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  number text NOT NULL,
  student_id uuid NOT NULL,
  year_id uuid NOT NULL,
  fee_structure_id uuid,
  currency currency_code NOT NULL,
  issued_on date NOT NULL,
  due_on date NOT NULL,
  status invoice_status NOT NULL DEFAULT 'issued',
  total_minor bigint NOT NULL CHECK (total_minor > 0),
  balance_minor bigint NOT NULL CHECK (balance_minor >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, number),
  CHECK (balance_minor <= total_minor),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id),
  FOREIGN KEY (school_id, year_id) REFERENCES academic_years (school_id, id),
  FOREIGN KEY (school_id, fee_structure_id) REFERENCES fee_structures (school_id, id)
);

CREATE UNIQUE INDEX invoices_student_structure_key ON invoices (student_id, fee_structure_id) WHERE status <> 'void' AND fee_structure_id IS NOT NULL;
CREATE INDEX invoices_student_idx ON invoices (school_id, student_id, currency, status);

CREATE TABLE invoice_items (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  invoice_id uuid NOT NULL,
  name text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, invoice_id) REFERENCES invoices (school_id, id)
);

CREATE TABLE discounts (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  invoice_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  reason text NOT NULL,
  requested_by uuid NOT NULL,
  approved_by uuid,
  status request_status NOT NULL DEFAULT 'requested',
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  FOREIGN KEY (school_id, invoice_id) REFERENCES invoices (school_id, id)
);

CREATE TABLE payments (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  student_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency currency_code NOT NULL,
  method payment_method NOT NULL,
  external_reference text,
  received_on date NOT NULL,
  recorder_id uuid NOT NULL REFERENCES users(id),
  status payment_status NOT NULL,
  verified_by uuid,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (method = 'cash' OR external_reference IS NOT NULL),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE UNIQUE INDEX payments_reference_key ON payments (school_id, method, external_reference) WHERE external_reference IS NOT NULL;
CREATE INDEX payments_recorder_day_idx ON payments (school_id, recorder_id, received_on);

CREATE TABLE payment_allocations (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  payment_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, payment_id) REFERENCES payments (school_id, id),
  FOREIGN KEY (school_id, invoice_id) REFERENCES invoices (school_id, id)
);

CREATE TABLE payment_reversals (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  payment_id uuid NOT NULL,
  reason text NOT NULL,
  cash_outcome text CHECK (cash_outcome IN ('returned_to_payer','kept_to_rerecord')),
  requested_by uuid NOT NULL,
  approved_by uuid,
  status request_status NOT NULL DEFAULT 'requested',
  posted_on date,
  close_id uuid,
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  FOREIGN KEY (school_id, payment_id) REFERENCES payments (school_id, id)
);

CREATE UNIQUE INDEX payment_reversals_one_approved ON payment_reversals (payment_id) WHERE status = 'approved';

CREATE TABLE receipts (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  number text NOT NULL,
  payment_id uuid NOT NULL UNIQUE,
  file_id uuid,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, number),
  FOREIGN KEY (school_id, payment_id) REFERENCES payments (school_id, id)
);

CREATE TABLE invoice_void_requests (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  invoice_id uuid NOT NULL,
  reason text NOT NULL,
  requested_by uuid NOT NULL,
  approved_by uuid,
  status request_status NOT NULL DEFAULT 'requested',
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  FOREIGN KEY (school_id, invoice_id) REFERENCES invoices (school_id, id)
);

CREATE TABLE day_closes (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  recorder_id uuid NOT NULL REFERENCES users(id),
  date date NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, recorder_id, date)
);

CREATE TABLE day_close_lines (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  close_id uuid NOT NULL,
  line_kind day_close_line_kind NOT NULL,
  currency currency_code NOT NULL,
  method payment_method NOT NULL,
  expected_minor bigint NOT NULL,
  counted_minor bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  FOREIGN KEY (school_id, close_id) REFERENCES day_closes (school_id, id)
);

-- ===== Messaging =====
CREATE TABLE announcements (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  audience jsonb NOT NULL,
  body text NOT NULL,
  segments integer NOT NULL,
  recipient_count integer NOT NULL,
  estimated_cost_minor bigint NOT NULL DEFAULT 0,
  sent_by uuid NOT NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE sms_messages (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  to_phone varchar(16) NOT NULL,
  body text NOT NULL,
  kind text NOT NULL,
  dedupe_key text NOT NULL,
  status sms_status NOT NULL DEFAULT 'queued',
  cancel_reason text,
  provider text,
  provider_id text,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  sent_at timestamptz,
  delivered_at timestamptz,
  announcement_id uuid,
  student_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  UNIQUE (school_id, dedupe_key)
);

CREATE INDEX sms_messages_status_idx ON sms_messages (school_id, status, created_at);

-- ===== Parent and student pages =====
CREATE TABLE portal_invites (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  kind portal_invite_kind NOT NULL,
  guardian_id uuid,
  student_id uuid,
  user_id uuid REFERENCES users(id),
  code_hash varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts <= 5),
  used_at timestamptz,
  issued_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id),
  CHECK ((guardian_id IS NULL) <> (student_id IS NULL)),
  FOREIGN KEY (school_id, guardian_id) REFERENCES guardians (school_id, id),
  FOREIGN KEY (school_id, student_id) REFERENCES students (school_id, id)
);

CREATE TABLE portal_download_logs (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  user_id uuid NOT NULL,
  student_id uuid NOT NULL,
  document_kind text NOT NULL,
  document_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE INDEX portal_download_logs_student_idx ON portal_download_logs (school_id, student_id);

-- ===== Governance =====
CREATE TABLE audit_logs (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  actor_user_id uuid,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  reason text,
  diff jsonb,
  ip text,
  user_agent text,
  request_id text,
  support_grant_id uuid,
  self_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE INDEX audit_logs_school_time_idx ON audit_logs (school_id, created_at);

CREATE TABLE data_export_logs (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  who uuid NOT NULL,
  what text NOT NULL,
  rows integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE consent_records (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  subject_type text NOT NULL,
  subject_id uuid NOT NULL,
  kind text NOT NULL,
  basis text NOT NULL,
  given_at timestamptz NOT NULL,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);

CREATE TABLE imports (
  id uuid PRIMARY KEY,
  school_id uuid NOT NULL REFERENCES schools(id),
  file_id uuid,
  status text NOT NULL DEFAULT 'uploaded',
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_file_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, id)
);
