# Requirements traceability

Maps spec v4.2 requirements and the client's decision note to code and tests. Status: **Built** (code + automated test), **Built (no test)**, **Screen** (UI exists), **Planned** (route registered, answers 501), **Not started**. The full route list with requirement IDs is in [api-routes.md](api-routes.md).

## 1. Client decision note

| Decision | Where it is enforced | Test | Status |
|---|---|---|---|
| Teachers give their own tests; there is **no Examination Officer** | `BUILTIN_ROLES` has none; gradesheet flow is teacher → principal | `permissions.test.ts` "no examination officer role"; `grades.test.ts` | Built |
| "Bursar" is called **Finance Officer** | Role `finance_officer`; words; `check:words` refuses "Bursar" anywhere in code | `words.test.ts`, `check:words` | Built |
| One person may hold **several roles** | `membership_roles`; permission union | shared `permissions.test.ts` (D41); `auth.test.ts`; web `navigation.test.ts` | Built |
| Features switched on/off by the EduCore team based on payment | `school_features` via `platform_set_feature()`; plans; read-only grace | `features.test.ts` (T16, T17) | Built + Screen |
| Nursery, KG, Elementary, JH and SH all configurable | `levels.stage`, `grading_kind` (rating for Nursery/KG) | calc `rating.test.ts` | Built (add level screen); class/section editing Planned |
| "Marksheet" is called **Gradesheet** | Words, routes, tables (`gradesheets`) | `check:words` | Built |
| Simple English | `words/en.ts`, `check:words` (banned words, 15/25-word limits, no literal JSX text) | `words.test.ts`, `pnpm check:words` | Built |
| Schools add their own admins and roles, apart from Teacher, Student and Parent | Role kinds `system` (fixed), `builtin`, `school`; `POST /roles` (feature `custom_roles`) | `permissions.test.ts` (SOD-06) | Built + Screen; edit/archive Planned |
| Parent and student sign-in in **release 1** | Parent page and student page, portal routes, plans (Standard: parent page; Full: student page), invitations and sign-in slips | `portal.test.ts` (T24–T27), `portal-accounts.test.ts`, e2e | Built + Screen |

## 2. Spec requirements (main IDs)

| IDs | Requirement | Code | Tests | Status |
|---|---|---|---|---|
| AUTH-01, AUTH-03 | Sign in by phone, email or student number; same message for unknown user or wrong password; lockout | `modules/auth` | `auth.test.ts` | Built |
| AUTH-04 | Security code for approval and money powers | `security/mfa.ts`, pipeline | `auth.test.ts` | Built |
| STF-01, STF-02 | Add staff by phone with roles; one-time set-up code; choose a password | `modules/staff`, `/auth/activate` | `staff.test.ts`, `staff.spec.ts` | Built + Screen |
| STF-07, AUTH-09 | Turn access off and on; sign the person out at once | `modules/staff` | `staff.test.ts` | Built + Screen |
| AUTH-07 | New one-time code for a forgotten staff password; signs out old sessions | `modules/staff`, `/auth/activate` | `staff.test.ts` | Built + Screen |
| AUTH-10 | Parent password code by SMS (15 minutes); same answer for every number; staff excluded | `/auth/reset/sms-request` | `portal-accounts.test.ts`, `parents.spec.ts` | Built + Screen |
| T1, T2, T22 | Tenant isolation, forced RLS | migrations, `withTenant` | `rls.test.ts`, `tenant.test.ts` | Built |
| T3, STU-05 | Teacher sees own sections; Finance Officer billing fields only | `students` module | `permissions.test.ts` | Built |
| SOD-01, SOD-02, SOD-05, SOD-06 | Separation of duties; no self-role change; no escalation | `finance`, `grades`, `roles`, DB triggers | `finance.test.ts`, `grades.test.ts`, `permissions.test.ts` | Built |
| STU-01, STU-02, D13 | New student, approval, admission number | `students` module | API tests (indirect) | Built + Screen (list/reject Planned) |
| STU-07..09 | Add, change, remove parents (history kept), main contact; change student details with a reason for name or birth date; before and after in the activity log | `students/changes.ts`, web `studentChanges.tsx` | `enrollment.test.ts`, e2e `students.spec.ts` | Built + Screen |
| STU-10..12, D56 | Put in a class, move class (history kept), transfer out, withdraw, graduate, died; come back with the same record and number | `students/changes.ts`, web `ClassCard` | `enrollment.test.ts`, e2e `students.spec.ts` | Built + Screen |
| SCH-03, SCH-04, D61 | The school adds its own classes per level, sections, subjects, and the subjects each class takes (report card order, core flag); stop using with checks | `academics/setup.ts`, web `setupClasses.tsx`, `setup.tsx` | `setup.test.ts`, e2e `setup.spec.ts` | Built + Screen |
| SCH-06, T3, D61 | Teacher assignments per section and subject, class teacher; only subjects the class takes; only staff who can enter grades; a teacher opens gradesheets only for assigned subjects and enters grades only for students in the class | `academics/setup.ts`, `grades/routes.ts` | `setup.test.ts`, `grades.test.ts` | Built + Screen |
| STU-13, D08, D62 | Promotion rules per level (pass mark, repeat line on the yearly general average, red marks allowed, summer school limit); suggestion, principal decision with reason for overrides; summer school marks settle promote or repeat; year card shows Promoted to / Condition in / Retained in | `calc/promotion.ts`, `grades/promotions.ts`, `reportCards.ts`, web `promotions.tsx` | calc tests, `promotions.test.ts`, e2e `setup.spec.ts` | Built + Screen |
| SCH-02 | Add a school year with semesters, periods, exam weeks and days off; checked dates; overlapping years refused (DATE_OVERLAP); starts as planned | `academics/years.ts`, web `newYear.tsx` | `yearstart.test.ts`, e2e `newYear.spec.ts` | Built + Screen |
| STU-14, 9.4, D64 | Year start: next class per class, preview, move in batches of 200 (no duplicates, continues after an interruption), skipped students listed and picked up later, graduates and leavers, then make the new year current on purpose | `students/yearStart.ts`, web `newYear.tsx` | `yearstart.test.ts` | Built + Screen |
| STU-15..17, 9.5, D65 | Spreadsheet import: template with the school's class names; upload (≤5 MB, ≤5,000 rows) checked row by row with row, column and plain message; nothing written until confirm; confirm writes valid new rows in batches with parents and a class; re-run matches on student number or name and date of birth (no duplicates); formula cells kept as text; rows-to-fix download (Excel/CSV, formula guard) | `students/import.ts`, `app.ts` (larger body for this path), web `importStudents.tsx` | `import.test.ts`, e2e `import.spec.ts` | Built + Screen |
| ATT-01, ATT-06, D35 | Roll for school days within 7 days back | `attendance`, `calc/attendance` | `attendance.test.ts`, calc tests | Built + Screen |
| 10.2, T4, T5 | Offline sync: idempotent rolls, version conflicts | `attendance`, `web/offline` | `attendance.test.ts`, `sync.test.ts` | Built + Screen |
| ATT-08, D33, T13 | Absence SMS only before cut-off the same day; cancel if corrected | `attendance`, worker | `attendance.test.ts` | Built |
| 13.3 (attendance), ATT-09, D63 | Daily report by class with present rate; classes with no roll by the school's time; students absent 3+ of the last 10 school days; monthly register per class; one student's history; print, Excel and CSV; downloads logged; teachers see own classes | `attendance/reports.ts`, `http/tableExport.ts`, `calc/attendance`, `pdf/tableReport.ts`, web `attendanceReports.tsx` | `attendance-reports.test.ts`, calc and pdf tests, e2e `attendanceReports.spec.ts` | Built + Screen |
| ATT-05 | Changing an earlier day's roll needs a reason (roll screen and offline phones keep it); the activity log keeps before, after and why; older than 7 days needs attendance.amend.old; no late absence texts | `attendance/routes.ts` (`POST /attendance/rolls` with `changeReason`, `PATCH /attendance/rolls/:id`), web `attendance.tsx`, `offline/` | `attendance-changes.test.ts`, `attendance.test.ts`, e2e `rollChange.spec.ts` | Built + Screen |
| RES-03, D07 | Gradesheet with tests; blanks never count as zero | `grades`, `calc/grading` | `grades.test.ts`, calc tests | Built + Screen |
| D04, D05, E2, E3, T21 | Semester/year averages, rounding, mid-year joiners, all-excused | `calc/grading/number.ts` | calc tests | Built (calculation); results screen Planned |
| RES-05, RES-08, D58 | Release one or a whole class; semester and year results stored only when every period and exam the student was in is released; mid-year joiner (T21) | `grades/routes.ts`, `grades/results.ts`, `calc` | `results.test.ts`, calc tests | Built + Screen |
| RES-07 (grade list) | Broadsheet on screen, printed (A4 landscape) and as Excel; rank and class position when ranking is on (D06) | `grades/results.ts`, `pdf/broadsheet.ts`, web `pages/results.tsx` | `results.test.ts`, pdf tests, e2e `results.spec.ts` | Built + Screen |
| RES-07 (report cards), 11.6, PRT-09, D59 | Card made by the system when every subject of the class is released for a period, semester or year; stored snapshot with reference and versions; school-wide staff list, print and make again; students and parents print their own; openings logged; teachers cannot make or open cards | `grades/reportCards.ts`, `portal/routes.ts`, web `documents.tsx`, `portal.tsx` | `reportcards.test.ts`, `navigation.test.ts`, e2e `school.spec.ts` | Built + Screen |
| D53, RES-09, D60 | Conduct and Progress (E, G, S, I, U) and a remark per student per period by the class teacher (or principal); principal remark per semester; school switch for the conduct rows; cards already made update themselves | `grades/classReports.ts`, `reportCards.ts`, web `classReports.tsx`, settings | `classreports.test.ts`, pdf tests, e2e `classReports.spec.ts` | Built + Screen |
| RES-06, RES-07 (transcript), RES-12 | Corrections, transcripts, Nursery and KG rating cards | registry, pdf templates | pdf tests | Templates built; routes Planned |
| T7 | Released grades frozen | DB trigger | `grades.test.ts` | Built |
| RES-10, 11.5 | Rating grading for Nursery/KG | `calc/grading/rating.ts`, rating card template | calc + pdf tests | Built (no rating entry screen yet) |
| FIN-04, FIN-06, D11, T8, T10 | Record payment, oldest bill first, same currency, gap-free receipts, idempotent | `finance`, `calc/finance` | `finance.test.ts`, calc tests | Built + Screen |
| T15, D10 | LRD and USD never combined | DB trigger, `totalsByCurrency` | `finance.test.ts`, shared/calc tests | Built |
| FIN-08, FIN-09 | Payments immutable; cancellation by approval | DB triggers, `finance` | `finance.test.ts` | Built + Screen |
| T14 | Day close blocks payments on a closed day | `finance` | `finance.test.ts` | Built (no day-close screen) |
| FIN-01..03, D55 | Fee structures per class or level and per currency, one bill or bulk bills for a class, credit applied same currency only | `finance/bills.ts`, web `pages/bills.tsx` | `fees.test.ts`, e2e `fees.spec.ts` | Built + Screen |
| FIN-05 | Payments to check: mobile money and bank payments checked by a second person | `finance/bills.ts`, web `CheckingPage` | `fees.test.ts` | Built + Screen |
| FIN-11, FIN-12, FIN-15 | Reductions, bill cancellation, money owed report | registry | — | Planned |
| FIN-07, D67 | Receipt: print from the statement (browser); stored PDF made by the worker (again when the payment is checked or reversed); 5-minute download link | `GET /payments/:id/receipt`, `GET /receipts/:id/pdf`, worker `processors/receipt.ts`, web `ReceiptButton`, `PdfDownloadButton` | `fees.test.ts`, `files.test.ts`, pdf tests, e2e `fees.spec.ts` | Built + Screen |
| PRT-06, PRT-11, PRT-12, T24–T27 | Parent/student pages, hidden children, released results only, delay | `portal` module | `portal.test.ts` | Built + Screen |
| PRT-01, PRT-02, PRT-04 | Invite one parent or a whole class; one-time code by SMS and on printed sign-in slips | `modules/portal/accounts.ts`, `pdf/templates/signInSlips.ts` | `portal-accounts.test.ts`, `parents.spec.ts`, pdf tests | Built + Screen |
| PRT-03, D48 | Student sign-in slips for levels with student sign-in on | `modules/portal/accounts.ts` | `portal-accounts.test.ts` | Built + Screen |
| PRT-06 | Hide a child from one parent, with a reason | `modules/portal/accounts.ts` | `portal-accounts.test.ts` | Built + Screen |
| PRT-08 | Sign out on all devices | `modules/portal/accounts.ts` | `portal-accounts.test.ts` | Built + Screen |
| STU-07 (confirm link) | Confirm a parent belongs to a student | `modules/portal/accounts.ts` | `portal-accounts.test.ts` | Built + Screen |
| PRT-09, D67 | Logged report-card and receipt downloads: portal PDF links for the parent's own children only, each one written to `portal_download_logs` | `GET /portal/receipts/:id/pdf`, `GET /portal/report-cards/:id/pdf`, web `portal.tsx` | `files.test.ts` | Built + Screen |
| 15 (files), D67 | Private bucket (S3-compatible) or local folder in development; type read from the bytes and allowed list (PDF, JPEG, PNG, XLSX); size limits; SHA-256; 5-minute signed links after the permission check; report card PDF per version; import file and rows-to-fix file kept | `packages/storage`, `files/links.ts`, worker `processors/reportCard.ts`, `students/import.ts` | `packages/storage/test/storage.test.ts`, `files.test.ts`, `reportcards.test.ts` | Built; live bucket not yet tried |
| 7.1, 7.2, ENT-04, ENT-05 | Feature dependencies, read-only, switches with reasons | `shared/features.ts`, `platform` | `features.test.ts`, shared tests | Built + Screen |
| PLAT-01 | EduCore team school list | `platform` | e2e (indirect) | Built + Screen |
| PLAT-02..04 | First owner, suspend, support access | registry | — | Planned |
| COM-04, COM-06 | SMS parts, quiet hours | `packages/sms` (`rules.ts`) | `packages/sms/test/providers.test.ts` | Built |
| COM-02, 13.1, D27, D66 | SMS providers (Orange Liberia, Twilio, fallback); retries after 1, 5 and 30 minutes, refused messages fail at once; state history per message; delivery reports by webhook (Orange secret token, Twilio signature); history on the Messages page | `packages/sms`, worker `processors/sms.ts`, API `messaging/webhooks.ts`, `GET /sms-messages/:id`, web `misc.tsx` | `providers.test.ts`, `sms-delivery.test.ts`, e2e `messages.spec.ts` | Built + Screen; live networks not yet tested |
| AUD-02, AUD-03 | Activity log, append-only | `audit/audit.ts`, grants | `auth.test.ts`, `rls.test.ts` | Built |
| T12 | Every route has feature + permission | registry | `routes.test.ts` | Built |
| T28 | Parents never reach staff routes | pipeline | `permissions.test.ts` | Built |
| 16.2 | Phone-friendly, 44 px targets, status with icon + words | `components/ui` | `phone.spec.ts` | Built |
| 17, NFR-18 | Plain English | `words` | `words.test.ts`, `check:words` | Built |
| D54 | Owner may give any role; anyone who manages staff may give Teacher | `canAssignRole` | shared `permissions.test.ts`, `staff.test.ts` | Built — decided |
| D53 | Conduct/progress marks, nationality, transfer reason, promotion statement on report card and transcript | `student_period_marks`, templates | pdf tests | Decided: keep; data and print layout built, entry screen in roadmap |
| EXP-01/02 | Data export | registry | — | Planned |
