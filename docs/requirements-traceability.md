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
| Parent and student sign-in in **release 1** | Parent page and student page, portal routes, plans (Standard: parent page; Full: student page) | `portal.test.ts` (T24–T27), e2e | Built + Screen; invitations Planned |

## 2. Spec requirements (main IDs)

| IDs | Requirement | Code | Tests | Status |
|---|---|---|---|---|
| AUTH-01, AUTH-03 | Sign in by phone, email or student number; same message for unknown user or wrong password; lockout | `modules/auth` | `auth.test.ts` | Built |
| AUTH-04 | Security code for approval and money powers | `security/mfa.ts`, pipeline | `auth.test.ts` | Built |
| AUTH-07, AUTH-10 | Reset codes, parent SMS reset | registry | — | Planned |
| T1, T2, T22 | Tenant isolation, forced RLS | migrations, `withTenant` | `rls.test.ts`, `tenant.test.ts` | Built |
| T3, STU-05 | Teacher sees own sections; Finance Officer billing fields only | `students` module | `permissions.test.ts` | Built |
| SOD-01, SOD-02, SOD-05, SOD-06 | Separation of duties; no self-role change; no escalation | `finance`, `grades`, `roles`, DB triggers | `finance.test.ts`, `grades.test.ts`, `permissions.test.ts` | Built |
| STU-01, STU-02, D13 | New student, approval, admission number | `students` module | API tests (indirect) | Built + Screen (list/reject Planned) |
| STU-07..17 | Parents, enrollment changes, import, rollover | registry | — | Planned |
| ATT-01, ATT-06, D35 | Roll for school days within 7 days back | `attendance`, `calc/attendance` | `attendance.test.ts`, calc tests | Built + Screen |
| 10.2, T4, T5 | Offline sync: idempotent rolls, version conflicts | `attendance`, `web/offline` | `attendance.test.ts`, `sync.test.ts` | Built + Screen |
| ATT-08, D33, T13 | Absence SMS only before cut-off the same day; cancel if corrected | `attendance`, worker | `attendance.test.ts` | Built |
| ATT-05 | Change a past roll with a reason | registry | — | Planned |
| RES-03, D07 | Gradesheet with tests; blanks never count as zero | `grades`, `calc/grading` | `grades.test.ts`, calc tests | Built + Screen |
| D04, D05, E2, E3, T21 | Semester/year averages, rounding, mid-year joiners, all-excused | `calc/grading/number.ts` | calc tests | Built (calculation); results screen Planned |
| RES-05..07 | Results, rank, broadsheet view | `calc` (rank, aggregate) | calc tests | Calculation built; screen Planned |
| T7 | Released grades frozen | DB trigger | `grades.test.ts` | Built |
| RES-10, 11.5 | Rating grading for Nursery/KG | `calc/grading/rating.ts`, rating card template | calc + pdf tests | Built (no rating entry screen yet) |
| FIN-04, FIN-06, D11, T8, T10 | Record payment, oldest bill first, same currency, gap-free receipts, idempotent | `finance`, `calc/finance` | `finance.test.ts`, calc tests | Built + Screen |
| T15, D10 | LRD and USD never combined | DB trigger, `totalsByCurrency` | `finance.test.ts`, shared/calc tests | Built |
| FIN-08, FIN-09 | Payments immutable; cancellation by approval | DB triggers, `finance` | `finance.test.ts` | Built + Screen |
| T14 | Day close blocks payments on a closed day | `finance` | `finance.test.ts` | Built (no day-close screen) |
| FIN-01..03, FIN-05, FIN-11, FIN-12, FIN-15 | Fee structures, bills, checking, reductions, bill cancellation, money owed report | registry | — | Planned |
| FIN-07 | Receipt PDF | worker `receipt.ts`, `pdf/receipt.ts` | pdf tests | Built (download route Planned) |
| PRT-06, PRT-11, PRT-12, T24–T27 | Parent/student pages, hidden children, released results only, delay | `portal` module | `portal.test.ts` | Built + Screen |
| PRT-01..04, PRT-08, PRT-09 | Invitations, sign-in slips, sign out everywhere, logged downloads | registry | — | Planned |
| 7.1, 7.2, ENT-04, ENT-05 | Feature dependencies, read-only, switches with reasons | `shared/features.ts`, `platform` | `features.test.ts`, shared tests | Built + Screen |
| PLAT-01 | EduCore team school list | `platform` | e2e (indirect) | Built + Screen |
| PLAT-02..04 | First owner, suspend, support access | registry | — | Planned |
| COM-04, COM-06 | SMS parts, quiet hours | worker `providers/sms.ts` | `sms.test.ts` | Built |
| AUD-02, AUD-03 | Activity log, append-only | `audit/audit.ts`, grants | `auth.test.ts`, `rls.test.ts` | Built |
| T12 | Every route has feature + permission | registry | `routes.test.ts` | Built |
| T28 | Parents never reach staff routes | pipeline | `permissions.test.ts` | Built |
| 16.2 | Phone-friendly, 44 px targets, status with icon + words | `components/ui` | `phone.spec.ts` | Built |
| 17, NFR-18 | Plain English | `words` | `words.test.ts`, `check:words` | Built |
| D53 | Conduct/progress marks, nationality, transfer reason, promotion statement on report card and transcript | `student_period_marks`, templates | pdf tests | Proposed — **needs client confirmation** |
| EXP-01/02 | Data export | registry | — | Planned |
