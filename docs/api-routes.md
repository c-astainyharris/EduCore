# API route catalogue

Generated from the route registry by `pnpm docs:routes`. 55 routes are built; 110 are planned and answer **501 NOT_IMPLEMENTED** after every access check.

| Method | Path (/api/v1) | Feature | Permission | Built | What it does |
|---|---|---|---|---|---|
| GET | `/healthz` | public | public | yes | Liveness |
| GET | `/readyz` | public | public | yes | Readiness: database reachable |
| POST | `/auth/login` | public | public | yes | Sign in with phone, email or student number and password (AUTH-01, AUTH-03) |
| POST | `/auth/mfa/enroll` | core | signed_in | yes | Start security-code set-up: returns an otpauth link (AUTH-04) |
| POST | `/auth/mfa` | core | signed_in | yes | Check the security code; first success turns MFA on and returns recovery codes (AUTH-04, AUTH-09) |
| POST | `/auth/active-school` | core | signed_in | yes | Choose the school for this session; issues a new session ID (AUTH-06) |
| POST | `/auth/logout` | core | signed_in | yes | Sign out this device |
| GET | `/auth/me` | core | signed_in | yes | Who am I: user, school, roles, permissions and features for the UI |
| POST | `/auth/password` | core | signed_in | planned | Change own password (AUTH-02) |
| POST | `/auth/reset/redeem` | public | public | planned | Redeem a one-time reset code (AUTH-07) |
| POST | `/auth/activate` | public | public | planned | Parent or student first sign-in with a set-up code (PRT-02, PRT-03) |
| POST | `/auth/reset/sms-request` | public | public | planned | Parent password code by SMS (AUTH-10) |
| GET | `/platform/schools` | platform | super_admin | yes | List schools (PLAT-01) |
| POST | `/platform/schools` | platform | super_admin | yes | Create a school with a plan; first owner is added separately (PLAT-01) |
| GET | `/platform/schools/:id/features` | platform | super_admin | yes | A school's feature switches (ENT-05) |
| PATCH | `/platform/schools/:id/features/:code` | platform | super_admin | yes | Switch one feature on, view-only or off for a school (ENT-04, 15.4) |
| PUT | `/platform/schools/:id/plan` | platform | super_admin | yes | Assign a plan: writes its features into the school's switches (7.3) |
| GET | `/platform/plans` | platform | super_admin | yes | List plans and their features |
| POST | `/platform/schools/:id/suspend` | platform | super_admin | planned | Suspend a school and revoke its sessions (PLAT-03) |
| POST | `/platform/schools/:id/reactivate` | platform | super_admin | planned | Reactivate a school (PLAT-03) |
| POST | `/platform/schools/:id/owner` | platform | super_admin | planned | Create the first owner and a set-up code (PLAT-02) |
| POST | `/platform/support-grants` | platform | super_admin | planned | Ask a school for time-limited support access (PLAT-04) |
| POST | `/platform/plans` | platform | super_admin | planned | Create a plan |
| GET | `/school` | core | dashboard.read | yes | School profile |
| PATCH | `/school/settings` | core | school.settings.manage | yes | Change school rules: SMS cut-off, prefixes, single-approver mode (SCH-08, D39) |
| GET | `/school/plan` | core | plan.read | yes | This school's plan and feature switches (ENT-05) |
| GET | `/support-grants` | core | support.grant | planned | List support access requests |
| POST | `/support-grants/:id/approve` | core | support.grant | planned | Approve EduCore support access for 1 to 72 hours (PLAT-04) |
| POST | `/support-grants/:id/revoke` | core | support.grant | planned | End support access now |
| GET | `/permissions` | core | user.manage | yes | The closed permission list with plain-word labels for the role checklist (D50) |
| GET | `/roles` | core | user.manage | yes | System, built-in and school roles with their permissions |
| POST | `/roles` | custom_roles | role.manage | yes | Make a school role from the permission checklist (STF-04, SOD-06) |
| GET | `/staff` | core | user.manage | yes | Staff with their roles (STF-05) |
| POST | `/staff/:id/roles` | core | user.manage | yes | Set a staff member's roles; any combination is allowed (STF-03, SOD-04..06) |
| POST | `/staff` | core | user.manage | planned | Add a staff member by phone (STF-01, STF-02) |
| PATCH | `/staff/:id` | core | user.manage | planned | Change a staff member's name |
| POST | `/staff/:id/disable` | core | user.manage | planned | Disable a staff member and revoke sessions (STF-07) |
| POST | `/staff/:id/reset-code` | core | user.manage | planned | Issue a one-time password reset code (AUTH-07) |
| PATCH | `/roles/:id` | custom_roles | role.manage | planned | Change a school role (STF-04) |
| POST | `/roles/:id/archive` | custom_roles | role.manage | planned | Archive a school role (5.1) |
| PUT | `/roles/:id/label` | core | school.settings.manage | planned | Change a role's display label (D47) |
| GET | `/delegations` | core | user.manage | planned | List delegations (5.5) |
| POST | `/delegations` | core | any of: grades.release, correction.approve | planned | Give approval power for up to 90 days (5.5) |
| POST | `/delegations/:id/revoke` | core | user.manage | planned | End a delegation now |
| GET | `/academic-years` | core | any of: academic.setup, dashboard.read | yes | School years with semesters, periods and days off (SCH-02) |
| GET | `/levels` | core | any of: academic.setup, student.read, dashboard.read | yes | Levels with their classes and sections (SCH-03) |
| POST | `/levels` | core | academic.setup | yes | Add a level in one of the five stages; grading kind defaults by stage (8.1) |
| GET | `/subjects` | core | any of: academic.setup, dashboard.read | yes | Subjects and skill areas |
| POST | `/academic-years` | core | academic.setup | planned | Create (academic-years) |
| POST | `/semesters` | core | academic.setup | planned | Create (semesters) |
| POST | `/marking-periods` | core | academic.setup | planned | Create (marking-periods) |
| POST | `/days-off` | core | academic.setup | planned | Create (days-off) |
| POST | `/classes` | core | academic.setup | planned | Create (classes) |
| POST | `/sections` | core | academic.setup | planned | Create (sections) |
| POST | `/subjects` | core | academic.setup | planned | Create (subjects) |
| POST | `/class-subjects` | core | academic.setup | planned | Create (class-subjects) |
| POST | `/teacher-assignments` | core | academic.setup | planned | Create (teacher-assignments) |
| POST | `/marking-periods/:id/lock` | grades | grading.setup | planned | Lock a marking period (SCH-07) |
| GET | `/grading-schemes` | grades | grading.setup | planned | Grading rules by level (SCH-05) |
| POST | `/grading-schemes` | grades | grading.setup | planned | New grading rules version (SCH-05, SCH-06) |
| GET | `/setup-checklist` | core | school.settings.manage | planned | What is still missing (SCH-09) |
| GET | `/students` | core | student.read | yes | Search students by name, student number or parent phone (STU-06) |
| GET | `/students/:id` | core | student.read | yes | One student; teachers see own sections only, Finance Officer billing fields only (STU-05) |
| POST | `/admissions` | core | admission.manage | yes | Start an application for a new student (STU-01) |
| POST | `/admissions/:id/approve` | core | admission.manage | yes | Approve: creates student, admission number, parents and enrollment in one transaction (STU-03, STU-04) |
| GET | `/admissions` | core | admission.manage | planned | List applications by status (STU-02) |
| PATCH | `/admissions/:id` | core | admission.manage | planned | Edit a draft application |
| POST | `/admissions/:id/submit` | core | admission.manage | planned | Submit an application (STU-02) |
| POST | `/admissions/:id/mark-incomplete` | core | admission.manage | planned | Mark incomplete with a reason (STU-02) |
| POST | `/admissions/:id/reject` | core | admission.manage | planned | Reject with a reason (STU-02) |
| PATCH | `/students/:id` | core | student.write | planned | Change student details; legal name and birth date need a reason (STU-09) |
| GET | `/students/:id/duplicates` | core | student.write | planned | Likely duplicates (STU-03) |
| POST | `/students/:id/documents` | core | student.write | planned | Upload a document, PDF or JPEG up to 5 MB (STU-05) |
| POST | `/students/:id/guardians` | core | student.write | planned | Add a parent (STU-07) |
| PATCH | `/guardians/:id` | core | student.write | planned | Change a parent's details (STU-08) |
| POST | `/guardian-links/:id/verify` | core | guardian.verify | planned | Confirm a parent link (STU-07) |
| POST | `/guardian-links/:id/revoke` | core | guardian.verify | planned | Remove a parent link, keeping history (STU-07) |
| POST | `/students/:id/enrollments` | core | enrollment.manage | planned | Enroll a student (STU-10) |
| POST | `/enrollments/:id/move` | core | enrollment.manage | planned | Move to another section (STU-10) |
| POST | `/enrollments/:id/end` | core | enrollment.manage | planned | Transfer out, withdraw or graduate (STU-11) |
| GET | `/promotions` | grades | promotion.decide | planned | Promotion suggestions (D08, 9.4) |
| POST | `/promotions/decide` | grades | promotion.decide | planned | Record promotion decisions (STU-13) |
| POST | `/rollovers` | core | enrollment.manage | planned | Start the new school year (STU-14) |
| GET | `/rollovers/:id` | core | enrollment.manage | planned | Year start progress |
| GET | `/imports/template` | core | import.run | planned | Download the XLSX import template (9.5) |
| POST | `/imports` | core | import.run | planned | Upload a student list (STU-15) |
| GET | `/imports/:id` | core | import.run | planned | Import preview with row errors (STU-15) |
| POST | `/imports/:id/confirm` | core | import.run | planned | Write valid rows (STU-16, STU-17) |
| GET | `/attendance/sections` | attendance | attendance.mark | yes | Sections this user can take attendance for, with roster for offline caching (16.3) |
| GET | `/attendance/roster` | attendance | attendance.mark | yes | Roster and saved statuses for one section and date (ATT-01) |
| POST | `/attendance/rolls` | attendance | attendance.mark | yes | Submit a roll; Idempotency-Key = device operation ID; baseVersion conflict = 409 (10.2) |
| PATCH | `/attendance/rolls/:id` | attendance | attendance.mark | planned | Change a past roll with a reason (ATT-05) |
| GET | `/attendance/reports/daily` | attendance | attendance.mark | planned | Daily attendance by section (13.3) |
| GET | `/attendance/reports/student` | attendance | attendance.mark | planned | One student's attendance history (13.3) |
| GET | `/attendance/reports/monthly` | attendance | attendance.mark | planned | Monthly summary (13.3) |
| GET | `/gradesheets` | grades | any of: grades.enter, grades.release | yes | Gradesheets: a teacher's own, or all for the principal |
| POST | `/gradesheets` | grades | grades.enter | yes | Open a gradesheet for an assigned section and subject (RES-01) |
| GET | `/gradesheets/:id` | grades | any of: grades.enter, grades.release | yes | A gradesheet with its tests, students and grades (RES-03) |
| POST | `/gradesheets/:id/assessments` | grades | grades.enter | yes | Add a test, quiz, homework or exam with its highest score (RES-02) |
| PUT | `/gradesheets/:id/scores` | grades | grades.enter | yes | Save grades; version must match (RES-03, 15.1 concurrency) |
| POST | `/gradesheets/:id/submit` | grades | grades.enter | yes | Send the finished gradesheet to the principal; every box must be filled (RES-03, RES-04) |
| POST | `/gradesheets/:id/return` | grades | grades.release | yes | Send back to the teacher with a reason (RES-04) |
| POST | `/gradesheets/:id/release` | grades | grades.release | yes | Release: compute and store results, freeze grades; never by the teacher who entered them (RES-05, SOD-02) |
| POST | `/gradesheets/release-section` | grades | grades.release | planned | Release every checked gradesheet of a section (RES-05) |
| PUT | `/gradesheets/:id/ratings` | grades | grades.enter | planned | Save Nursery and Kindergarten ratings (RES-10) |
| POST | `/gradesheets/:id/corrections` | grades | correction.request | planned | Ask to change released grades (RES-06) |
| POST | `/corrections/:id/approve` | grades | correction.approve | planned | Approve a correction; new report card version (RES-06, SOD-01) |
| POST | `/corrections/:id/reject` | grades | correction.approve | planned | Say no to a correction |
| GET | `/students/:id/transfer-grades` | grades | transfer_grades.enter | planned | Grades from the old school (RES-11) |
| POST | `/students/:id/transfer-grades` | grades | transfer_grades.enter | planned | Enter grades from the old school (RES-11) |
| POST | `/transfer-grades/:id/approve` | grades | correction.approve | planned | Approve grades from the old school (RES-11, SOD-01) |
| PUT | `/students/:id/comments` | grades | any of: grades.enter, grades.release | planned | Teacher and principal comments (RES-09) |
| PUT | `/students/:id/period-marks` | grades | grades.enter | planned | Conduct and progress per period (proposed D53) |
| GET | `/report-cards` | report_cards | report.read | planned | A student's report cards and versions (RES-07, 11.6) |
| POST | `/report-cards/batch` | report_cards | report.read | planned | Report cards for a whole section, built by the worker (RES-07) |
| GET | `/broadsheets` | report_cards | report.read | planned | Grade list for a section, PDF and XLSX (RES-07) |
| GET | `/students/:id/transcript` | transcripts | report.read | planned | Transcript for years recorded in EduCore (RES-07) |
| POST | `/payments` | fees | payment.record | yes | Record a payment: allocate, receipt, audit in one transaction (FIN-04..07, 12.3) |
| GET | `/students/:id/statement` | fees | any of: finance.read, payment.record | yes | Student statement per currency: bills, payments, balance (FIN-15) |
| POST | `/payments/:id/reversal-requests` | fees | reversal.request | yes | Ask to cancel a payment, with a reason (FIN-09) |
| POST | `/reversals/:id/approve` | fees | reversal.approve | yes | Approve a payment cancellation; never by the person who asked (FIN-09, SOD-01, 12.3) |
| POST | `/day-closes` | fees | day.close | yes | End-of-day count for the signed-in recorder; differences need a note (FIN-14, SOD-03) |
| GET | `/approvals` | core | any of: reversal.approve, discount.approve, invoice.void.approve, correction.approve, grades.release | yes | Everything waiting for approval in one list (13.2, 16.2) |
| GET | `/fee-structures` | fees | any of: fee.setup, finance.read | planned | Fee structures (FIN-01) |
| POST | `/fee-structures` | fees | fee.setup | planned | Create a fee structure (FIN-01) |
| POST | `/invoices` | fees | invoice.create | planned | Make one bill (FIN-02, FIN-03) |
| POST | `/invoices/bulk` | fees | invoice.create | planned | Make bills for a class or level, as a job (FIN-02) |
| GET | `/invoices` | fees | any of: finance.read, invoice.create | planned | List bills |
| POST | `/invoices/:id/discounts` | fees | discount.request | planned | Ask to reduce a fee (FIN-11) |
| POST | `/invoices/:id/void-requests` | fees | invoice.void.request | planned | Ask to cancel a bill (FIN-12) |
| POST | `/payments/:id/verify` | fees | payment.verify | planned | Mark a non-cash payment checked (FIN-05) |
| GET | `/payments` | fees | any of: finance.read, payment.record | planned | List payments |
| GET | `/receipts/:id/pdf` | fees | any of: finance.read, payment.record | planned | Receipt PDF (FIN-07) |
| POST | `/discounts/:id/approve` | fees | discount.approve | planned | Approve a fee reduction (FIN-11, SOD-01) |
| POST | `/discounts/:id/reject` | fees | discount.approve | planned | Say no to a fee reduction |
| POST | `/reversals/:id/reject` | fees | reversal.approve | planned | Say no to a payment cancellation |
| POST | `/invoice-void-requests/:id/approve` | fees | invoice.void.approve | planned | Approve a bill cancellation (FIN-12) |
| POST | `/invoice-void-requests/:id/reject` | fees | invoice.void.approve | planned | Say no to a bill cancellation |
| GET | `/finance/arrears` | fees | finance.read | planned | Money owed by class and age (FIN-15) |
| GET | `/finance/collections` | fees | finance.read | planned | Money collected by day, method and currency (13.3) |
| GET | `/day-closes` | fees | any of: day.close, finance.read | planned | End-of-day count history |
| GET | `/portal/students` | portal | portal.student.read | yes | My children (parent) or myself (student), with today's summary (PRT-11) |
| GET | `/portal/students/:id/attendance` | portal | portal.attendance.read | yes | Each school day's status this year (13.6.2) |
| GET | `/portal/students/:id/results` | portal | portal.results.read | yes | Released grades only, after the release delay (13.6.2, PRT-12, T25) |
| GET | `/portal/students/:id/statement` | portal | portal.fees.read | yes | Bills, payments and balance per currency (13.6.2) |
| GET | `/portal/students/:id/report-cards` | portal | portal.report_cards.read | planned | Released report cards (13.6.2) |
| GET | `/portal/report-cards/:id/pdf` | portal | portal.report_cards.read | planned | Download a report card, logged (PRT-09) |
| GET | `/portal/receipts/:id/pdf` | portal | portal.fees.read | planned | Download a receipt, logged (PRT-09) |
| GET | `/portal/students/:id/messages` | portal | portal.messages.read | planned | School messages, last 90 days (13.6.2) |
| POST | `/portal/sign-out-everywhere` | portal | portal.account | planned | Sign out on all devices (PRT-08) |
| GET | `/portal-accounts` | core | portal.manage | planned | Parent and student account status (13.6.3) |
| POST | `/guardian-links/:id/portal-invite` | parent_portal | portal.manage | planned | Invite one parent by SMS (PRT-01) |
| POST | `/sections/:id/parent-invites` | parent_portal | portal.manage | planned | Invite all parents of a section (PRT-01) |
| POST | `/students/:id/student-sign-in` | student_portal | portal.manage | planned | Print a student's sign-in slip (PRT-03, PRT-04) |
| POST | `/sections/:id/student-sign-in` | student_portal | portal.manage | planned | Print slips for a whole section (PRT-03) |
| POST | `/student-guardians/:id/portal-access` | parent_portal | portal.manage | planned | Hide or show a child to one parent (PRT-06) |
| POST | `/portal-accounts/:userId/disable` | core | portal.manage | planned | Disable a parent or student account |
| GET | `/dashboard` | core | dashboard.read | yes | Which overview cards this user may see (13.2) |
| GET | `/dashboard/:card` | core | dashboard.read | yes | One overview card; cards load independently (13.2) |
| POST | `/exports` | core | data.export | planned | Full data export as a ZIP, built by the worker (EXP-01) |
| GET | `/exports/:id` | core | data.export | planned | Download an export: 24 hours, single use, MFA (EXP-02) |
| GET | `/audit-logs` | core | audit.read | yes | Activity log with filters (AUD-04) |
| GET | `/sms-messages` | sms_announcements | announcement.send | yes | Delivery list of recent SMS (COM-02) |
| POST | `/announcements/preview` | sms_announcements | announcement.send | planned | Recipients, parts and cost before sending (COM-01) |
| POST | `/announcements` | sms_announcements | announcement.send | planned | Send an announcement after confirm (COM-01, COM-03) |
