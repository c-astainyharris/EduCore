-- EduCore Liberia security layer (spec v4.2, 4.4, 14.3, 18.1).
-- Runs as educore_owner. The roles educore_app and educore_readonly are created by
-- scripts/db-setup.ts (or docker/postgres/init.sql) before migrations run.

-- Helper: current tenant and user from transaction-local settings (set_config(..., true)).
CREATE OR REPLACE FUNCTION app_school_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.school_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- ===== Grants =====
GRANT USAGE ON SCHEMA public TO educore_app, educore_readonly;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO educore_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO educore_readonly;
GRANT EXECUTE ON FUNCTION app_school_id(), app_user_id(), immutable_unaccent(text) TO educore_app, educore_readonly;

-- Append-only tables (AUD-03): INSERT and SELECT only.
REVOKE UPDATE, DELETE ON audit_logs, platform_audit_logs, portal_download_logs, gradesheet_events, data_export_logs FROM educore_app;
-- Financial records are never deleted (FIN-08).
REVOKE DELETE ON payments, payment_allocations, receipts, invoice_items, invoices, payment_reversals, day_close_lines, day_closes FROM educore_app;
-- Feature switches are written only through platform_set_feature (7.4).
REVOKE INSERT, UPDATE, DELETE ON school_features FROM educore_app;

-- ===== Row-level security: tenant isolation on every school-owned table =====
ALTER TABLE academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_years FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON academic_years
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE admissions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON admissions
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE announcements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON announcements
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE assessment_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assessment_scores
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON assessments
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_records
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON attendance_sessions
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON audit_logs
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE calendar_days_off ENABLE ROW LEVEL SECURITY;
ALTER TABLE calendar_days_off FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON calendar_days_off
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE class_subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_subjects FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON class_subjects
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON classes
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE comments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON comments
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_records FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON consent_records
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE corrections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON corrections
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE data_export_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_export_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON data_export_logs
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE day_close_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_close_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON day_close_lines
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE day_closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE day_closes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON day_closes
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE delegations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON delegations
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE discounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE discounts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON discounts
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE document_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON document_counters
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON enrollments
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE fee_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fee_items
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE fee_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE fee_structures FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fee_structures
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
ALTER TABLE files FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON files
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE gradesheet_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE gradesheet_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON gradesheet_events
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE gradesheet_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE gradesheet_ratings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON gradesheet_ratings
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE gradesheets ENABLE ROW LEVEL SECURITY;
ALTER TABLE gradesheets FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON gradesheets
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE grading_schemes ENABLE ROW LEVEL SECURITY;
ALTER TABLE grading_schemes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON grading_schemes
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON guardians
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON idempotency_keys
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE imports FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON imports
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_items
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE invoice_void_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_void_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_void_requests
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoices
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE levels FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON levels
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE marking_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE marking_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON marking_periods
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE membership_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON membership_roles
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payment_allocations
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE payment_reversals ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_reversals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payment_reversals
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON payments
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE portal_download_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_download_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON portal_download_logs
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE portal_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_invites FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON portal_invites
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE promotion_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotion_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON promotion_decisions
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON receipts
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE report_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_cards FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON report_cards
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE school_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_features FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON school_features
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE school_role_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_role_labels FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON school_role_labels
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sections
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE semesters ENABLE ROW LEVEL SECURITY;
ALTER TABLE semesters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON semesters
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE sms_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE sms_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sms_messages
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE student_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_documents
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE student_guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardians FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_guardians
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE student_period_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_period_marks FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_period_marks
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE student_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_results FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_results
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE student_transfers_out ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_transfers_out FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON student_transfers_out
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE students FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON students
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON subjects
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE teacher_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON teacher_assignments
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());
ALTER TABLE transfer_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE transfer_grades FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON transfer_grades
  USING (school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());

-- Memberships are readable by their own user before a school is chosen (A14).
ALTER TABLE school_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY own_or_tenant ON school_memberships
  USING (user_id = app_user_id() OR school_id = app_school_id())
  WITH CHECK (school_id = app_school_id());

-- System and built-in roles (school_id NULL) are visible to every school but never writable by the app.
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles FORCE ROW LEVEL SECURITY;
CREATE POLICY roles_read ON roles FOR SELECT USING (school_id IS NULL OR school_id = app_school_id());
CREATE POLICY roles_write ON roles FOR INSERT WITH CHECK (school_id = app_school_id());
CREATE POLICY roles_update ON roles FOR UPDATE USING (school_id = app_school_id()) WITH CHECK (school_id = app_school_id());
CREATE POLICY roles_delete ON roles FOR DELETE USING (school_id = app_school_id());

ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions FORCE ROW LEVEL SECURITY;
CREATE POLICY role_permissions_read ON role_permissions FOR SELECT USING (school_id IS NULL OR school_id = app_school_id());
CREATE POLICY role_permissions_write ON role_permissions FOR INSERT WITH CHECK (school_id = app_school_id());
CREATE POLICY role_permissions_delete ON role_permissions FOR DELETE USING (school_id = app_school_id());

-- Only the migration role (educore_owner) may write system and built-in role rows.
CREATE POLICY roles_migrations ON roles TO educore_owner USING (true) WITH CHECK (true);
CREATE POLICY role_permissions_migrations ON role_permissions TO educore_owner USING (true) WITH CHECK (true);

-- Memberships listed for login need the user's own rows when several schools exist.
-- The membership_roles of those memberships are read after the school is chosen.

-- ===== updated_at maintenance =====
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER academic_years_updated_at BEFORE UPDATE ON academic_years FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER admissions_updated_at BEFORE UPDATE ON admissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER announcements_updated_at BEFORE UPDATE ON announcements FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER assessment_scores_updated_at BEFORE UPDATE ON assessment_scores FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER assessments_updated_at BEFORE UPDATE ON assessments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER attendance_records_updated_at BEFORE UPDATE ON attendance_records FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER attendance_sessions_updated_at BEFORE UPDATE ON attendance_sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER audit_logs_updated_at BEFORE UPDATE ON audit_logs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER calendar_days_off_updated_at BEFORE UPDATE ON calendar_days_off FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER class_subjects_updated_at BEFORE UPDATE ON class_subjects FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER classes_updated_at BEFORE UPDATE ON classes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER comments_updated_at BEFORE UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER consent_records_updated_at BEFORE UPDATE ON consent_records FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER corrections_updated_at BEFORE UPDATE ON corrections FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER data_export_logs_updated_at BEFORE UPDATE ON data_export_logs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER day_close_lines_updated_at BEFORE UPDATE ON day_close_lines FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER day_closes_updated_at BEFORE UPDATE ON day_closes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER delegations_updated_at BEFORE UPDATE ON delegations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER discounts_updated_at BEFORE UPDATE ON discounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER enrollments_updated_at BEFORE UPDATE ON enrollments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER fee_items_updated_at BEFORE UPDATE ON fee_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER fee_structures_updated_at BEFORE UPDATE ON fee_structures FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER files_updated_at BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER gradesheet_events_updated_at BEFORE UPDATE ON gradesheet_events FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER gradesheet_ratings_updated_at BEFORE UPDATE ON gradesheet_ratings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER gradesheets_updated_at BEFORE UPDATE ON gradesheets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER grading_schemes_updated_at BEFORE UPDATE ON grading_schemes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER guardians_updated_at BEFORE UPDATE ON guardians FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER imports_updated_at BEFORE UPDATE ON imports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER invoice_items_updated_at BEFORE UPDATE ON invoice_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER invoice_void_requests_updated_at BEFORE UPDATE ON invoice_void_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER levels_updated_at BEFORE UPDATE ON levels FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER marking_periods_updated_at BEFORE UPDATE ON marking_periods FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER membership_roles_updated_at BEFORE UPDATE ON membership_roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER mfa_recovery_codes_updated_at BEFORE UPDATE ON mfa_recovery_codes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER payment_allocations_updated_at BEFORE UPDATE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER payment_reversals_updated_at BEFORE UPDATE ON payment_reversals FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER payments_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER plan_features_updated_at BEFORE UPDATE ON plan_features FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER plans_updated_at BEFORE UPDATE ON plans FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER platform_audit_logs_updated_at BEFORE UPDATE ON platform_audit_logs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER portal_download_logs_updated_at BEFORE UPDATE ON portal_download_logs FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER portal_invites_updated_at BEFORE UPDATE ON portal_invites FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER promotion_decisions_updated_at BEFORE UPDATE ON promotion_decisions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER receipts_updated_at BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER report_cards_updated_at BEFORE UPDATE ON report_cards FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER roles_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER school_features_updated_at BEFORE UPDATE ON school_features FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER school_memberships_updated_at BEFORE UPDATE ON school_memberships FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER school_role_labels_updated_at BEFORE UPDATE ON school_role_labels FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER schools_updated_at BEFORE UPDATE ON schools FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sections_updated_at BEFORE UPDATE ON sections FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER semesters_updated_at BEFORE UPDATE ON semesters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sessions_updated_at BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER sms_messages_updated_at BEFORE UPDATE ON sms_messages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER student_documents_updated_at BEFORE UPDATE ON student_documents FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER student_guardians_updated_at BEFORE UPDATE ON student_guardians FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER student_period_marks_updated_at BEFORE UPDATE ON student_period_marks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER student_results_updated_at BEFORE UPDATE ON student_results FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER student_transfers_out_updated_at BEFORE UPDATE ON student_transfers_out FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER students_updated_at BEFORE UPDATE ON students FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER subjects_updated_at BEFORE UPDATE ON subjects FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER support_grants_updated_at BEFORE UPDATE ON support_grants FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER teacher_assignments_updated_at BEFORE UPDATE ON teacher_assignments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER transfer_grades_updated_at BEFORE UPDATE ON transfer_grades FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ===== Financial immutability (FIN-08, 14.3) =====
CREATE OR REPLACE FUNCTION guard_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.student_id, NEW.amount_minor, NEW.currency, NEW.method, NEW.external_reference, NEW.received_on, NEW.recorder_id, NEW.school_id)
     IS DISTINCT FROM (OLD.student_id, OLD.amount_minor, OLD.currency, OLD.method, OLD.external_reference, OLD.received_on, OLD.recorder_id, OLD.school_id) THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD' USING HINT = 'payments are posted and can only change status';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
       (OLD.status = 'unverified' AND NEW.status IN ('verified','reversed')) OR
       (OLD.status = 'verified' AND NEW.status = 'reversed')) THEN
    RAISE EXCEPTION 'INVALID_STATE' USING HINT = 'payment status transition not allowed';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_immutable BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment_update();

CREATE OR REPLACE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'IMMUTABLE_RECORD' USING HINT = TG_TABLE_NAME || ' rows are never changed'; END $$;
CREATE TRIGGER payment_allocations_immutable BEFORE UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER invoice_items_immutable BEFORE UPDATE OR DELETE ON invoice_items FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION refuse_change();

CREATE OR REPLACE FUNCTION guard_receipt_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.number, NEW.payment_id, NEW.school_id) IS DISTINCT FROM (OLD.number, OLD.payment_id, OLD.school_id)
     OR (OLD.voided_at IS NOT NULL AND NEW.voided_at IS DISTINCT FROM OLD.voided_at) THEN
    RAISE EXCEPTION 'IMMUTABLE_RECORD' USING HINT = 'only voided_at may be set, once';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER receipts_immutable BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION guard_receipt_update();

-- D10 / T15: an allocation must be in the payment's own currency.
CREATE OR REPLACE FUNCTION guard_allocation_currency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pay_cur currency_code; inv_cur currency_code;
BEGIN
  SELECT currency INTO pay_cur FROM payments WHERE id = NEW.payment_id AND school_id = NEW.school_id;
  SELECT currency INTO inv_cur FROM invoices WHERE id = NEW.invoice_id AND school_id = NEW.school_id;
  IF pay_cur IS DISTINCT FROM inv_cur THEN
    RAISE EXCEPTION 'CURRENCY_MISMATCH' USING HINT = 'payment and bill currencies differ';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_allocations_currency BEFORE INSERT ON payment_allocations FOR EACH ROW EXECUTE FUNCTION guard_allocation_currency();

-- ===== Released grades and locked periods (14.3, RES-05, SCH-07) =====
CREATE OR REPLACE FUNCTION guard_released_grades() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE gs_id uuid; gs_status gradesheet_status; gs_period uuid; locked timestamptz; corr uuid;
BEGIN
  IF TG_TABLE_NAME = 'assessment_scores' THEN
    SELECT a.gradesheet_id INTO gs_id FROM assessments a WHERE a.id = COALESCE(NEW.assessment_id, OLD.assessment_id);
  ELSE
    gs_id := COALESCE(NEW.gradesheet_id, OLD.gradesheet_id);
  END IF;
  SELECT status, period_id INTO gs_status, gs_period FROM gradesheets WHERE id = gs_id;
  corr := NULLIF(current_setting('app.correction_id', true), '')::uuid;
  IF gs_status = 'released' AND NOT EXISTS (
       SELECT 1 FROM corrections c WHERE c.id = corr AND c.gradesheet_id = gs_id AND c.status = 'approved') THEN
    RAISE EXCEPTION 'INVALID_STATE' USING HINT = 'released grades change only through an approved correction';
  END IF;
  IF gs_period IS NOT NULL THEN
    SELECT locked_at INTO locked FROM marking_periods WHERE id = gs_period;
    IF locked IS NOT NULL AND corr IS NULL THEN
      RAISE EXCEPTION 'PERIOD_LOCKED' USING HINT = 'marking period is locked';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER assessment_scores_frozen BEFORE INSERT OR UPDATE OR DELETE ON assessment_scores FOR EACH ROW EXECUTE FUNCTION guard_released_grades();
CREATE TRIGGER gradesheet_ratings_frozen BEFORE INSERT OR UPDATE OR DELETE ON gradesheet_ratings FOR EACH ROW EXECUTE FUNCTION guard_released_grades();

-- ===== Roles (5.1, D50) =====
CREATE OR REPLACE FUNCTION guard_role_permission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r_code text;
BEGIN
  SELECT code INTO r_code FROM roles WHERE id = NEW.role_id;
  IF NEW.permission IN ('role.manage','support.grant','school.close') AND r_code IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'ROLE_ESCALATION' USING HINT = 'owner-reserved permission';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER role_permissions_owner_reserved BEFORE INSERT OR UPDATE ON role_permissions FOR EACH ROW EXECUTE FUNCTION guard_role_permission();

CREATE OR REPLACE FUNCTION guard_membership_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r_school uuid;
BEGIN
  SELECT school_id INTO r_school FROM roles WHERE id = NEW.role_id;
  IF r_school IS NOT NULL AND r_school <> NEW.school_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING HINT = 'role belongs to another school';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_roles_same_school BEFORE INSERT OR UPDATE ON membership_roles FOR EACH ROW EXECUTE FUNCTION guard_membership_role();

-- ===== Single-approver mode (D39, 5.4) =====
CREATE OR REPLACE FUNCTION guard_self_approved() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.self_approved AND COALESCE((SELECT (settings->>'single_approver_mode')::boolean FROM schools WHERE id = NEW.school_id), false) = false THEN
    RAISE EXCEPTION 'SELF_APPROVAL' USING HINT = 'single-approver mode is off';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER corrections_self_approved BEFORE INSERT OR UPDATE ON corrections FOR EACH ROW EXECUTE FUNCTION guard_self_approved();
CREATE TRIGGER discounts_self_approved BEFORE INSERT OR UPDATE ON discounts FOR EACH ROW EXECUTE FUNCTION guard_self_approved();
CREATE TRIGGER gradesheets_self_approved BEFORE INSERT OR UPDATE ON gradesheets FOR EACH ROW EXECUTE FUNCTION guard_self_approved();
CREATE TRIGGER invoice_void_requests_self_approved BEFORE INSERT OR UPDATE ON invoice_void_requests FOR EACH ROW EXECUTE FUNCTION guard_self_approved();
CREATE TRIGGER payment_reversals_self_approved BEFORE INSERT OR UPDATE ON payment_reversals FOR EACH ROW EXECUTE FUNCTION guard_self_approved();
CREATE TRIGGER transfer_grades_self_approved BEFORE INSERT OR UPDATE ON transfer_grades FOR EACH ROW EXECUTE FUNCTION guard_self_approved();

-- ===== Feature switches: the only write path (7.4) =====
-- SECURITY DEFINER runs as educore_owner; FORCE RLS still applies, so the function
-- sets the tenant context for the target school and restores the caller's afterwards.
CREATE OR REPLACE FUNCTION platform_set_feature(p_school uuid, p_feature text, p_state feature_state, p_until date, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE caller uuid := app_user_id(); prev text := current_setting('app.school_id', true);
BEGIN
  IF caller IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = caller AND is_super_admin AND status = 'active') THEN
    RAISE EXCEPTION 'FORBIDDEN' USING HINT = 'super-admin only';
  END IF;
  PERFORM set_config('app.school_id', p_school::text, true);
  INSERT INTO school_features (id, school_id, feature, state, until, reason, changed_by, changed_at)
  VALUES (gen_random_uuid(), p_school, p_feature, p_state, p_until, p_reason, caller, now())
  ON CONFLICT (school_id, feature) DO UPDATE
    SET state = EXCLUDED.state, until = EXCLUDED.until, reason = EXCLUDED.reason,
        changed_by = EXCLUDED.changed_by, changed_at = EXCLUDED.changed_at;
  PERFORM set_config('app.school_id', COALESCE(prev, ''), true);
END $$;

CREATE OR REPLACE FUNCTION platform_get_features(p_school uuid)
RETURNS TABLE (feature text, state feature_state, until date, reason text, changed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE caller uuid := app_user_id(); prev text := current_setting('app.school_id', true);
BEGIN
  IF caller IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = caller AND is_super_admin) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING HINT = 'super-admin only';
  END IF;
  PERFORM set_config('app.school_id', p_school::text, true);
  RETURN QUERY SELECT f.feature, f.state, f.until, f.reason, f.changed_at FROM school_features f WHERE f.school_id = p_school ORDER BY f.feature;
  PERFORM set_config('app.school_id', COALESCE(prev, ''), true);
END $$;

-- Nightly grace job (ENT-07): on → read_only → off when `until` has passed. Called by the worker
-- with no tenant context; it touches only school_features.
CREATE OR REPLACE FUNCTION platform_expire_features(p_today date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer := 0; c integer; r record; prev text := current_setting('app.school_id', true);
BEGIN
  FOR r IN SELECT DISTINCT s.id FROM schools s LOOP
    PERFORM set_config('app.school_id', r.id::text, true);
    UPDATE school_features SET
      state = CASE WHEN state = 'on' AND reason ILIKE '%non-payment%' THEN 'read_only'::feature_state ELSE 'off'::feature_state END,
      until = CASE WHEN state = 'on' AND reason ILIKE '%non-payment%' THEN p_today + 30 ELSE NULL END,
      changed_at = now()
    WHERE school_id = r.id AND until IS NOT NULL AND until < p_today AND state <> 'off';
    GET DIAGNOSTICS c = ROW_COUNT;
    n := n + c;
  END LOOP;
  PERFORM set_config('app.school_id', COALESCE(prev, ''), true);
  RETURN n;
END $$;

REVOKE ALL ON FUNCTION platform_set_feature(uuid, text, feature_state, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_get_features(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform_expire_features(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_set_feature(uuid, text, feature_state, date, text) TO educore_app;
GRANT EXECUTE ON FUNCTION platform_get_features(uuid) TO educore_app;
GRANT EXECUTE ON FUNCTION platform_expire_features(date) TO educore_app;

-- Future tables created by educore_owner get the same grants.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO educore_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO educore_readonly;

-- The pg-boss job schema is created by scripts/db-setup.ts (owned by educore_app).
