
> educore-liberia@0.1.0 docs:routes C:\Users\Christian A. Harris\Desktop\Programing\Clients_Projects\EduCore
> tsx --conditions=development scripts/list-routes.ts

# API route catalogue

Generated from the route registry by `pnpm docs:routes`. 214 routes are built; 1 are planned and answer **501 NOT_IMPLEMENTED** after every access check.

| Method | Path (/api/v1) | Feature | Permission | Built | What it does |
|---|---|---|---|---|---|
| GET | `/healthz` | public | public | yes | Liveness |
| GET | `/readyz` | public | public | yes | Readiness: database reachable |
| GET | `/site` | public | public | yes | Which site this address is, and the school's sign-in branding (D72) |
| GET | `/site/logo` | public | public | yes | The logo of the school found from this address; the only file served without sign-in (D72) |
| POST | `/auth/login` | public | public | yes | Sign in with phone, email or student number and password (AUTH-01, AUTH-03) |
| POST | `/auth/mfa/enroll` | core | signed_in | yes | Start security-code set-up: returns an otpauth link (AUTH-04) |
| POST | `/auth/mfa` | core | signed_in | yes | Check the security code; first success turns MFA on and returns recovery codes (AUTH-04, AUTH-09) |
| POST | `/auth/active-school` | core | signed_in | yes | Choose the school for this session; issues a new session ID (AUTH-06) |
| POST | `/auth/logout` | core | signed_in | yes | Sign out this device |
| GET | `/auth/me` | core | signed_in | yes | Who am I: user, school, roles, permissions and features for the UI |
| POST | `/auth/password` | core | signed_in | yes | Change own password; other devices are signed out (AUTH-02, AUTH-09) |
| POST | `/auth/activate` | public | public | yes | Choose a password with a one-time set-up or reset code (STF-02, AUTH-07) |
| POST | `/auth/reset/sms-request` | public | public | yes | Parent asks for a password code by SMS; same answer for every number (AUTH-10) |
| GET | `/platform/schools` | platform | super_admin | yes | List schools (PLAT-01) |
| POST | `/platform/schools` | platform | super_admin | yes | Create a school with a plan; first owner is added separately (PLAT-01) |
| GET | `/platform/schools/:id/features` | platform | super_admin | yes | A school's feature switches (ENT-05) |
| PATCH | `/platform/schools/:id/features/:code` | platform | super_admin | yes | Switch one feature on, view-only or off for a school (ENT-04, 15.4) |
| PUT | `/platform/schools/:id/plan` | platform | super_admin | yes | Assign a plan: writes its features into the school's switches (7.3) |
| GET | `/platform/plans` | platform | super_admin | yes | List plans and their features |
| POST | `/platform/schools/:id/suspend` | platform | super_admin | yes | Suspend a school: everyone there is signed out and cannot sign in; nothing is deleted (PLAT-03) |
| POST | `/platform/schools/:id/reactivate` | platform | super_admin | yes | Reactivate a suspended school (PLAT-03) |
| POST | `/platform/schools/:id/owner` | platform | super_admin | yes | Add the school's first owner with a one-time set-up code (PLAT-02) |
| POST | `/platform/plans` | platform | super_admin | yes | Add a plan: a named set of features; features that need others must include them (7.3) |
| POST | `/platform/support-grants` | platform | super_admin | yes | Ask a school's owner for read-only support access, 1 to 72 hours, with a reason (PLAT-04) |
| GET | `/platform/support-grants` | platform | super_admin | yes | Support requests and grants across schools, newest first (PLAT-04) |
| POST | `/platform/support-grants/:id/enter` | platform | super_admin | yes | Open the school under an allowed grant: read-only, every request audited (PLAT-04, PLAT-05) |
| POST | `/platform/support-grants/leave` | platform | super_admin | yes | Leave the school opened under support access |
| GET | `/platform/domains` | platform | super_admin | yes | Every school address with its school, kind and status (D72) |
| POST | `/platform/schools/:id/subdomain` | platform | super_admin | yes | Set or change a school's main address; the old one is retired and stays reserved (D72) |
| POST | `/platform/domains/:id/disable` | platform | super_admin | yes | Turn a school address off; the school is not suspended (D72) |
| POST | `/platform/domains/:id/enable` | platform | super_admin | yes | Turn a school address back on (D72) |
| POST | `/platform/schools/:id/custom-domains` | platform | super_admin | planned | Add a school's own domain for DNS checks (later release; D72) |
| GET | `/school` | core | dashboard.read | yes | School profile |
| PATCH | `/school/settings` | core | school.settings.manage | yes | Change school rules: SMS cut-off, prefixes, single-approver mode (SCH-08, D39) |
| GET | `/school/plan` | core | plan.read | yes | This school's plan and feature switches (ENT-05) |
| GET | `/permissions` | core | user.manage | yes | The closed permission list with plain-word labels for the role checklist (D50) |
| GET | `/roles` | core | user.manage | yes | System, built-in and school roles with their permissions |
| POST | `/roles` | custom_roles | role.manage | yes | Make a school role from the permission checklist (STF-04, SOD-06) |
| GET | `/staff` | core | user.manage | yes | Staff with their roles (STF-05) |
| POST | `/staff/:id/roles` | core | user.manage | yes | Set a staff member's roles; any combination is allowed (STF-03, SOD-04..06) |
| PATCH | `/roles/:id` | custom_roles | role.manage | yes | Change a school role (STF-04) |
| POST | `/roles/:id/archive` | custom_roles | role.manage | yes | Archive a school role no one holds (5.1) |
| PUT | `/roles/:id/label` | core | school.settings.manage | yes | Change a role's display label (D47) |
| GET | `/delegations` | core | user.manage | yes | List delegations (5.5) |
| POST | `/delegations` | core | any of: attendance.amend.old, grades.release, correction.approve, promotion.decide, reversal.approve, discount.approve, invoice.void.approve | yes | Give approval power for up to 90 days (5.5) |
| POST | `/delegations/:id/revoke` | core | user.manage | yes | End a delegation now |
| POST | `/staff` | core | user.manage | yes | Add a staff member by phone with their roles; gives a one-time set-up code (STF-01, STF-02) |
| PATCH | `/staff/:id` | core | user.manage | yes | Change a staff member's name as shown in this school |
| POST | `/staff/:id/disable` | core | user.manage | yes | Turn off a staff member's access to this school and sign them out (STF-07) |
| POST | `/staff/:id/enable` | core | user.manage | yes | Turn a staff member's access back on (STF-07) |
| POST | `/staff/:id/reset-code` | core | user.manage | yes | Give a staff member a new one-time code to set a password (AUTH-07, STF-02) |
| POST | `/staff/:id/mfa-reset` | core | user.manage | yes | Reset a staff member's security app and spare codes so they can set up a new one (AUTH-04, AUTH-09) |
| POST | `/classes` | core | academic.setup | yes | Add a class to a level, with its sections (SCH-03) |
| PATCH | `/classes/:id` | core | academic.setup | yes | Rename a class, mark it as the last class, or set the class students move up to (SCH-03, 9.4) |
| POST | `/classes/:id/archive` | core | academic.setup | yes | Stop using a class; only when no student is in it now. Its history stays (SCH-03) |
| POST | `/sections` | core | academic.setup | yes | Add a section to a class, like 7B (SCH-03) |
| PATCH | `/sections/:id` | core | academic.setup | yes | Rename a section |
| POST | `/sections/:id/archive` | core | academic.setup | yes | Stop using a section; only when no student is in it now and it is not the class's last one |
| POST | `/subjects` | core | academic.setup | yes | Add a subject, or a skill area for Nursery and Kindergarten (SCH-04) |
| PATCH | `/subjects/:id` | core | academic.setup | yes | Rename a subject (its short code stays, so past records still match) |
| POST | `/subjects/:id/archive` | core | academic.setup | yes | Stop using a subject; refused while a class still takes it |
| GET | `/classes/:id/subjects` | core | any of: academic.setup, dashboard.read | yes | The subjects a class takes, in report card order |
| PUT | `/classes/:id/subjects` | core | academic.setup | yes | Set the subjects a class takes and their order; a subject with gradesheets this year cannot be removed (SCH-04) |
| GET | `/sections/:id/teachers` | core | any of: academic.setup, user.manage | yes | Who teaches each subject of a section this year, its class teacher, and who can be chosen (SCH-06) |
| PUT | `/sections/:id/teachers` | core | academic.setup | yes | Set the class teacher and the teacher of each subject of a section this year; only subjects the class takes (SCH-06, D61) |
| POST | `/academic-years` | core | academic.setup | yes | Add a school year with semesters, periods, exam weeks and days off; it starts as planned (SCH-02) |
| POST | `/semesters` | core | academic.setup | yes | Create a semester in a planned school year |
| POST | `/marking-periods` | core | academic.setup | yes | Create a marking period in a semester |
| POST | `/days-off` | core | academic.setup | yes | Add a day off to a school year |
| POST | `/marking-periods/:id/lock` | grades | grading.setup | yes | Lock a marking period (SCH-07) |
| GET | `/grading-schemes` | grades | grading.setup | yes | Grading rules versions by level (SCH-05) |
| POST | `/grading-schemes` | grades | grading.setup | yes | New grading rules version for a level (SCH-05, SCH-06) |
| GET | `/setup-checklist` | core | school.settings.manage | yes | What is still missing for school setup (SCH-09) |
| GET | `/academic-years` | core | any of: academic.setup, dashboard.read | yes | School years with semesters, periods and days off (SCH-02) |
| GET | `/levels` | core | any of: academic.setup, student.read, dashboard.read | yes | Levels with their classes and sections (SCH-03) |
| POST | `/levels` | core | academic.setup | yes | Add a level in one of the five stages; grading kind defaults by stage (8.1) |
| GET | `/subjects` | core | any of: academic.setup, dashboard.read | yes | Subjects and skill areas |
| PATCH | `/students/:id` | core | student.write | yes | Change student details; legal name and birth date need a reason (STU-09) |
| POST | `/students/:id/guardians` | core | student.write | yes | Add a parent; the same phone reuses the same parent record (STU-07, STU-08) |
| PATCH | `/guardians/:id` | core | student.write | yes | Change a parent's details for all their children; a new phone needs a reason (STU-08) |
| POST | `/guardian-links/:id/revoke` | core | guardian.verify | yes | Remove a parent link, keeping history (STU-07) |
| POST | `/guardian-links/:id/main-contact` | core | student.write | yes | Make this parent the main contact for the student (STU-07) |
| POST | `/students/:id/enrollments` | core | enrollment.manage | yes | Put a student in a class this year; brings back a student who left, same record and number (STU-10, STU-12) |
| POST | `/enrollments/:id/move` | core | enrollment.manage | yes | Move to another section; history kept, another class needs a reason (STU-10, D56) |
| POST | `/enrollments/:id/end` | core | enrollment.manage | yes | The student leaves: transfer out, withdraw, graduate or died; records kept (STU-11) |
| GET | `/year-starts/preview` | core | enrollment.manage | yes | Before the year start: each class, where its students go, and who is still waiting for a decision (STU-14) |
| POST | `/year-starts` | core | enrollment.manage | yes | Start moving students into the new school year; does the first batch of 200 (STU-14, D64) |
| POST | `/year-starts/:id/continue` | core | enrollment.manage | yes | Do the next batch of 200; safe to repeat after an interruption (STU-14) |
| GET | `/year-starts/:id` | core | enrollment.manage | yes | Progress of a year start (STU-14) |
| POST | `/academic-years/:id/make-current` | core | enrollment.manage | yes | Make the new year current and close the old one; only after a finished year start (9.4) |
| GET | `/imports/template` | core | import.run | yes | Download the Excel template, with this school's class names (9.5) |
| POST | `/imports` | core | import.run | yes | Upload a filled template; every row is checked and nothing is written yet (STU-15) |
| GET | `/imports/:id` | core | import.run | yes | An import's preview: rows that are new, already here, or with problems (STU-15) |
| POST | `/imports/:id/confirm` | core | import.run | yes | Write the next batch of valid new rows; rows with problems are never written (STU-16, D65) |
| GET | `/imports/:id/errors` | core | import.run | yes | Download the rows with problems, with a Problem column, to fix and upload again (9.5, STU-17) |
| GET | `/admissions` | core | admission.manage | yes | List applications by status (STU-02) |
| PATCH | `/admissions/:id` | core | admission.manage | yes | Edit an application that is not yet decided (STU-02) |
| POST | `/admissions/:id/submit` | core | admission.manage | yes | Submit an application, or resubmit one sent back as incomplete (STU-02) |
| POST | `/admissions/:id/mark-incomplete` | core | admission.manage | yes | Mark an application incomplete with a reason (STU-02) |
| POST | `/admissions/:id/reject` | core | admission.manage | yes | Reject an application with a reason (STU-02) |
| GET | `/students/:id/duplicates` | core | student.write | yes | Likely duplicates of a student: same name and birth date, or same guardian phone (STU-03) |
| GET | `/students/:id/documents` | core | student.read | yes | Documents kept for a student (STU-05) |
| POST | `/students/:id/documents` | core | student.write | yes | Upload a document, PDF or JPEG up to 5 MB (STU-05) |
| GET | `/students/:id/documents/:documentId/download` | core | student.read | yes | A 5-minute download link for a student's document (STU-05, D67) |
| GET | `/students` | core | student.read | yes | Search students by name, student number or parent phone (STU-06) |
| GET | `/students/:id` | core | student.read | yes | One student; teachers see own sections only, Finance Officer billing fields only (STU-05) |
| POST | `/admissions` | core | admission.manage | yes | Start an application for a new student (STU-01) |
| POST | `/admissions/:id/approve` | core | admission.manage | yes | Approve: creates student, admission number, parents and enrollment in one transaction (STU-03, STU-04) |
| GET | `/attendance/sections` | attendance | attendance.mark | yes | Sections this user can take attendance for, with roster for offline caching (16.3) |
| GET | `/attendance/roster` | attendance | attendance.mark | yes | Roster and saved statuses for one section and date (ATT-01) |
| POST | `/attendance/rolls` | attendance | attendance.mark | yes | Submit a roll; Idempotency-Key = device operation ID; baseVersion conflict = 409 (10.2) |
| PATCH | `/attendance/rolls/:id` | attendance | attendance.mark | yes | Change a roll with a reason; older than 7 days needs attendance.amend.old (ATT-05) |
| GET | `/attendance/reports/daily` | attendance | attendance.mark | yes | One day by class: rolls taken, present rate, classes with no roll, students often absent (13.3, ATT-09) |
| GET | `/attendance/reports/monthly` | attendance | attendance.mark | yes | A class's attendance register for one month: each school day per student, with totals (13.3) |
| GET | `/attendance/reports/student` | attendance | attendance.mark | yes | One student's attendance history with totals and days with no roll (13.3) |
| GET | `/class-reports/sections` | grades | any of: grades.enter, grades.release | yes | Classes this person may give conduct, progress and remarks for (D53) |
| GET | `/class-reports` | grades | any of: grades.enter, grades.release | yes | Conduct, progress and remarks of a class for a period, or principal remarks for a semester (RES-09) |
| PUT | `/class-reports` | grades | any of: grades.enter, grades.release | yes | Save conduct, progress and remarks; report cards already made are updated by the system (D53, RES-09, D60) |
| GET | `/levels/:id/grading-rules` | grades | any of: grading.setup, promotion.decide, academic.setup | yes | A level's pass mark and promotion rules (SCH-05, D62) |
| PUT | `/levels/:id/promotion-rules` | grades | grading.setup | yes | Set a level's pass mark, repeat line and summer school rules; saved as a new rules version, old results keep theirs (D62) |
| GET | `/promotions` | grades | promotion.decide | yes | Yearly results of a class with EduCore's suggestion, the decision and summer school marks (STU-13, D62) |
| POST | `/promotions/decide` | grades | promotion.decide | yes | Record promotion decisions; one that differs from EduCore's suggestion needs a reason (STU-13, D08, D62) |
| PUT | `/promotions/:studentId/summer-school` | grades | promotion.decide | yes | Enter summer school marks; when all are in, passed every subject → promoted, any failed → repeats (D62) |
| GET | `/gradesheets` | grades | any of: grades.enter, grades.release | yes | Gradesheets: a teacher's own, or all for the principal |
| POST | `/gradesheets` | grades | grades.enter | yes | Open a gradesheet for an assigned section and subject (RES-01) |
| GET | `/gradesheets/:id` | grades | any of: grades.enter, grades.release | yes | A gradesheet with its tests, students and grades (RES-03) |
| POST | `/gradesheets/:id/assessments` | grades | grades.enter | yes | Add a test, quiz, homework or exam with its highest score (RES-02) |
| PUT | `/gradesheets/:id/scores` | grades | grades.enter | yes | Save grades; version must match (RES-03, 15.1 concurrency) |
| POST | `/gradesheets/:id/submit` | grades | grades.enter | yes | Send the finished gradesheet to the principal; every box must be filled (RES-03, RES-04) |
| POST | `/gradesheets/:id/return` | grades | grades.release | yes | Send back to the teacher with a reason (RES-04) |
| POST | `/gradesheets/:id/release` | grades | grades.release | yes | Release: compute and store results, freeze grades; never by the teacher who entered them (RES-05, SOD-02) |
| POST | `/gradesheets/release-section` | grades | grades.release | yes | Release every gradesheet of a class that is waiting; ones the releaser entered are left for someone else (RES-05) |
| GET | `/results` | grades | any of: grades.release, report.read | yes | Results of a class for a period, semester or year: marks, averages, position (RES-05, RES-08, 11.4) |
| GET | `/report-cards` | report_cards | report.read | yes | Report cards of a class for a period, semester or year; school-wide staff only, never teachers (RES-07, D59) |
| POST | `/report-cards/batch` | report_cards | report.read | yes | Make or update the report cards of a class; complete students only; old versions kept (RES-07, 11.6) |
| GET | `/report-cards/:id` | report_cards | report.read | yes | One report card for printing, from its stored snapshot, with its versions (11.6) |
| GET | `/broadsheets` | report_cards | report.read | yes | Grade list (broadsheet) of a class as an Excel file; the screen prints the PDF (RES-07) |
| PUT | `/gradesheets/:id/ratings` | grades | grades.enter | yes | Save Nursery and Kindergarten ratings; version must match (RES-10) |
| POST | `/gradesheets/:id/corrections` | grades | correction.request | yes | Ask to change released grades; nothing changes until approved (RES-06) |
| GET | `/gradesheets/:id/corrections` | grades | correction.approve | yes | Corrections waiting for a decision on this released sheet (RES-06) |
| POST | `/corrections/:id/approve` | grades | correction.approve | yes | Approve a correction; the freeze trigger lets it through and results are rebuilt (RES-06, SOD-01) |
| POST | `/corrections/:id/reject` | grades | correction.approve | yes | Say no to a correction; the grades stay as released (RES-06) |
| GET | `/students/:id/transfer-grades` | grades | any of: transfer_grades.enter, correction.approve | yes | Marks from the old school, waiting and decided (RES-11) |
| POST | `/students/:id/transfer-grades` | grades | transfer_grades.enter | yes | Enter marks from the old school; they wait for approval (RES-11) |
| POST | `/transfer-grades/:id/approve` | grades | correction.approve | yes | Approve old-school marks; results, cards and the transcript pick them up (RES-11, SOD-01) |
| GET | `/students/:id/transcript` | transcripts | report.read | yes | Transcript for the years recorded in EduCore (RES-07) |
| GET | `/fee-structures` | fees | any of: fee.setup, finance.read, invoice.create | yes | Fee structures of the current year with their lines and how many bills each made (FIN-01) |
| POST | `/fee-structures` | fees | fee.setup | yes | Make a fee structure for one class or a whole level, in one currency (FIN-01) |
| PUT | `/fee-structures/:id` | fees | fee.setup | yes | Change a fee structure, only while no bills have been made from it (FIN-01) |
| POST | `/invoices` | fees | invoice.create | yes | Make one bill for a student, from a fee structure or with its own lines (FIN-02, FIN-03) |
| POST | `/invoices/bulk` | fees | invoice.create | yes | Make bills from a fee structure for every student it covers who has none yet (FIN-02, D55) |
| GET | `/invoices` | fees | any of: finance.read, invoice.create | yes | Bills for a class, a student or a fee structure, with what is still owed |
| GET | `/payments` | fees | any of: finance.read, payment.record, payment.verify | yes | Payments, for example those still waiting to be checked (FIN-05) |
| POST | `/payments/:id/verify` | fees | payment.verify | yes | Mark a mobile money or bank payment as checked against the statement (FIN-05, SOD-01) |
| GET | `/payments/:id/receipt` | fees | any of: finance.read, payment.record | yes | Receipt details for printing; the screen prints the receipt layout (FIN-07) |
| POST | `/payments` | fees | payment.record | yes | Record a payment: allocate, receipt, audit in one transaction (FIN-04..07, 12.3) |
| GET | `/students/:id/statement` | fees | any of: finance.read, payment.record | yes | Student statement per currency: bills, payments, balance (FIN-15) |
| POST | `/payments/:id/reversal-requests` | fees | reversal.request | yes | Ask to cancel a payment, with a reason (FIN-09) |
| POST | `/reversals/:id/approve` | fees | reversal.approve | yes | Approve a payment cancellation; never by the person who asked (FIN-09, SOD-01, 12.3) |
| POST | `/day-closes` | fees | day.close | yes | End-of-day count for the signed-in recorder; differences need a note (FIN-14, SOD-03) |
| GET | `/approvals` | core | any of: reversal.approve, discount.approve, invoice.void.approve, correction.approve, grades.release | yes | Everything waiting for approval in one list (13.2, 16.2) |
| POST | `/invoices/:id/discounts` | fees | discount.request | yes | Ask to reduce what a bill charges; never more than what is still owed (FIN-11) |
| POST | `/discounts/:id/approve` | fees | discount.approve | yes | Approve a fee reduction; the balance drops and the bill may become paid (FIN-11, SOD-01) |
| POST | `/discounts/:id/reject` | fees | discount.approve | yes | Say no to a fee reduction, with a reason the requester can read |
| POST | `/reversals/:id/reject` | fees | reversal.approve | yes | Say no to a payment cancellation, with a reason |
| POST | `/invoices/:id/void-requests` | fees | invoice.void.request | yes | Ask to cancel a bill; a bill with money paid on it must have the payments cancelled first (FIN-12) |
| POST | `/invoice-void-requests/:id/approve` | fees | invoice.void.approve | yes | Approve a bill cancellation; the bill leaves every statement and total (FIN-12, SOD-01) |
| POST | `/invoice-void-requests/:id/reject` | fees | invoice.void.approve | yes | Say no to a bill cancellation, with a reason |
| GET | `/finance/arrears` | fees | finance.read | yes | Money owed, by class and by how long each bill is past due (FIN-15) |
| GET | `/finance/collections` | fees | finance.read | yes | Money collected, by day, method and currency; cancelled payments are left out (13.3) |
| GET | `/day-closes` | fees | any of: day.close, finance.read | yes | End-of-day count history: who closed, what was expected and counted (FIN-14) |
| GET | `/portal-accounts` | core | portal.manage | yes | Parents or students with their sign-in status, optionally for one class (13.6.3) |
| POST | `/guardians/:id/portal-invite` | parent_portal | portal.manage | yes | Invite one parent: code by SMS and on a sign-in slip (PRT-01, PRT-02, PRT-04) |
| POST | `/sections/:id/parent-invites` | parent_portal | portal.manage | yes | Invite every parent of a class who has no account yet; returns sign-in slips (PRT-01, PRT-04) |
| POST | `/students/:id/student-sign-in` | student_portal | portal.manage | yes | Make a student's sign-in slip (PRT-03, PRT-04) |
| POST | `/sections/:id/student-sign-in` | student_portal | portal.manage | yes | Make sign-in slips for every student of a class who has no account yet (PRT-03) |
| POST | `/guardian-links/:id/verify` | core | guardian.verify | yes | Confirm that this parent belongs to this student (STU-07) |
| POST | `/guardian-links/:id/portal-access` | parent_portal | portal.manage | yes | Hide or show a child to one parent, with a reason when hiding (PRT-06) |
| POST | `/portal-accounts/:id/disable` | core | portal.manage | yes | Turn off a parent or student account in this school |
| POST | `/portal-accounts/:id/enable` | core | portal.manage | yes | Turn a parent or student account back on |
| POST | `/portal/sign-out-everywhere` | portal | portal.account | yes | Sign out on all devices (PRT-08) |
| GET | `/portal/students` | portal | portal.student.read | yes | My children (parent) or myself (student), with today's summary (PRT-11) |
| GET | `/portal/students/:id/attendance` | portal | portal.attendance.read | yes | Each school day's status this year (13.6.2) |
| GET | `/portal/students/:id/results` | portal | portal.results.read | yes | Released grades only, after the release delay (13.6.2, PRT-12, T25) |
| GET | `/portal/students/:id/statement` | portal | portal.fees.read | yes | Bills, payments and balance per currency (13.6.2) |
| GET | `/portal/students/:id/report-cards` | portal | portal.report_cards.read | yes | The student's report cards: made by the system once all grades for a term are released (13.6.2, D59) |
| GET | `/portal/report-cards/:id` | portal | portal.report_cards.read | yes | One report card for printing at home; every opening is logged (PRT-09) |
| GET | `/portal/receipts/:id/pdf` | portal | portal.fees.read | yes | A 5-minute download link for a receipt of the parent's own child; logged (PRT-09, D67) |
| GET | `/portal/report-cards/:id/pdf` | portal | portal.report_cards.read | yes | A 5-minute download link for the child's report card PDF; logged (PRT-09, D59, D67) |
| GET | `/portal/students/:id/messages` | portal | portal.messages.read | yes | School messages for this student, last 90 days (13.6.2) |
| GET | `/dashboard` | core | dashboard.read | yes | Which overview cards this user may see (13.2) |
| GET | `/dashboard/:card` | core | dashboard.read | yes | One overview card; cards load independently (13.2) |
| GET | `/reports/class-list` | core | student.read | yes | Class list of one section or a whole class: names, admission numbers, sex, primary guardian; Excel or CSV (REP) |
| GET | `/exports` | core | data.export | yes | Recent full data exports and their status (EXP-01) |
| POST | `/exports` | core | data.export | yes | Ask the worker for a full data export ZIP (EXP-01) |
| GET | `/exports/:id` | core | data.export | yes | One export's status, for polling while the worker builds it (EXP-01) |
| GET | `/exports/:id/download` | core | data.export | yes | A 5-minute link for the export ZIP: 24 hours, single use, MFA (EXP-02) |
| GET | `/audit-logs` | core | audit.read | yes | Activity log with filters (AUD-04) |
| GET | `/sms-messages` | sms_announcements | announcement.send | yes | Delivery list of recent SMS (COM-02) |
| GET | `/sms-messages/:id` | sms_announcements | announcement.send | yes | One SMS and every state it went through, with the provider's words (COM-02, D66) |
| POST | `/announcements/preview` | sms_announcements | announcement.send | yes | Recipients, parts and cost before sending (COM-01) |
| POST | `/announcements` | sms_announcements | announcement.send | yes | Send an announcement after confirm (COM-01, COM-03) |
| GET | `/announcements` | sms_announcements | announcement.send | yes | Announcements sent, with how their SMS are doing (COM-01, COM-02) |
| GET | `/notices` | core | dashboard.read | yes | My notices, newest first, with the unread count |
| POST | `/notices/:id/read` | core | dashboard.read | yes | Mark one of my notices as read |
| POST | `/notices/read-all` | core | dashboard.read | yes | Mark all my notices as read |
| GET | `/receipts/:id/pdf` | fees | any of: finance.read, payment.record | yes | A 5-minute download link for the receipt PDF (FIN-07, D67) |
| GET | `/report-cards/:id/pdf` | report_cards | report.read | yes | A 5-minute download link for one report card version's PDF (D59, D67) |
| GET | `/support-grants` | core | support.grant | yes | The EduCore team's support requests for this school (PLAT-04) |
| POST | `/support-grants/:id/approve` | core | support.grant | yes | Allow read-only support access for 1 to 72 hours, starting now (PLAT-04) |
| POST | `/support-grants/:id/end` | core | support.grant | yes | Say no to a request, or end allowed access at once (PLAT-04) |
| GET | `/school/branding` | core | school.settings.manage | yes | This school's sign-in branding and its addresses (D72) |
| PUT | `/school/branding` | core | school.settings.manage | yes | Change the sign-in layout, colour, welcome text and motto setting (D72) |
| POST | `/school/branding/logo` | core | school.settings.manage | yes | Upload the school logo shown on the sign-in page (PNG or JPEG, 300 KB; D72) |
| POST | `/school/branding/logo/remove` | core | school.settings.manage | yes | Remove the school logo from the sign-in page (D72) |
