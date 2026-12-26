# Implementation roadmap

Status as of this scaffold (December 2026). "Built" means code plus automated tests in this repository. "Screen" means a working page in `apps/web`. "Planned" routes exist in the registry and answer 501 after every access check (see `api-routes.md`).

## 1. What is built now

| Area | API | Screen | Tests |
|---|---|---|---|
| Sign in, security code, choose school, sign out, `/auth/me` | Built | Built (staff, parent, student sign-in) | API + e2e |
| Parent and student sign-in: account list per class, invite one parent or a whole class (code by SMS and on printed sign-in slips, four to a page), student sign-in slips for levels that allow it, confirm a parent link, hide a child from one parent, turn accounts off and on, sign out on all devices, parent password code by SMS | Built | Built (Parent and student sign-in page, student page Parents tab, Forgot password page, parent menu) | API + e2e |
| Staff accounts: add by phone with roles, one-time set-up code (shown once and sent by SMS), account set-up page, new code for a forgotten password, turn access off and on, rename | Built | Built (Staff and roles page, Set up account page) | API + e2e |
| Tenant isolation, RLS, roles, permission union, no escalation | Built | Role-aware menus | API + unit |
| Feature switches and plans (with read-only grace) | Built | School plan page; EduCore team switches | API + unit |
| Students: search, profile (scoped), new student + approval with number | Built | Built | API |
| School years, levels (add), subjects (list) | Read + add level | Built | — |
| Calendar set-up: semesters, marking periods, days off on a planned year, period lock, grading rules versions, setup checklist | Built | Built (years page, levels page) | API |
| Attendance: sections, roster, idempotent roll, version conflicts, absence SMS rules | Built | Built, offline outbox and conflict screen | API + web unit + e2e |
| Gradesheets: create, tests, scores, send, send back, release, frozen after release | Built | Built | API + e2e |
| Payments: record (idempotent), oldest-bill allocation per currency, receipt number, statement, cancellation request + approval, day close | Built | Fees page, approvals | API |
| Parent and student pages: children, attendance, released results, bills | Built | Built | API + e2e |
| SMS list, worker sending (console provider), quiet hours | Built | List | Worker unit |
| Print templates: report card, rating card, transcript, receipt | Templates built | Preview with sample data | PDF unit + e2e |
| School addresses (subdomains), sign-in tied to the school's address, sign-in branding with preview, EduCore team address controls (D72) | Built | Built (branded sign-in, branding settings, platform addresses) | API + e2e |
| Custom domains for schools (D72, later release) | Planned (501; database refuses an active one) | — | Refusal test |
| Plain-English words and checks | Built | All screens use word keys | `check:words`, unit |

## 2. Next steps, in order

**Step 1 — finish what schools need in the first term (release 1 must-haves)**
All built. See the list below.

Done in December 2026: fee structures and bills, with bulk bills for a class (FIN-01..03, D55); payment checking for mobile money and bank payments (FIN-05); receipt printing from a student's payments (FIN-07). Student changes: details, parents, moving class, leaving and coming back (STU-07..12, D56, D57). Results page: period, semester and year results, rank and class position, release a whole class, printed grade list and Excel (RES-05, RES-07 broadsheet, RES-08, D58). Report cards made by the system when every subject is released, printed by school-wide staff, students and parents; teachers never make them (RES-07, PRT-09, D59). Conduct, progress and remarks: class teachers fill their own class per period, the principal adds semester remarks, cards already made update themselves, and a school switch turns the conduct rows off (D53, RES-09, D60). School setup: classes, sections, subjects, class subjects and teacher assignments made by each school (SCH-03, SCH-04, SCH-06, D61). Promotion rules per level and summer school (STU-13, D62). Attendance reports: one day, month register, one student; print, Excel and CSV (13.3, ATT-09, D63). New school year and year start (SCH-02, STU-14, D64). Changing an earlier roll with a reason (ATT-05). Spreadsheet import of students and parents (STU-15..17, D65). SMS providers Orange Liberia and Twilio with fallback, retries and delivery reports (COM-02, D66). File storage with signed links, and kept receipt and report card PDFs (D67). Production set-up: Caddy with the security headers, images, encrypted backups with a restore test, ops check and runbooks (D68). Change own password, stronger password rules, security-code key rotation, scrubbed error reporting (D70). Platform tools: suspend and reactivate, first owner, plans, read-only support access approved by the owner (D71). School calendar set-up: semesters, marking periods and days off on a planned year, period lock, grading rules versions per level and the setup checklist (SCH-05, SCH-07, SCH-09). Roles and delegations: edit and archive school roles, relabel roles for the school, and lend approval powers for up to 90 days (STF-04, D47, 5.5). Admissions pipeline: applications list and workflow, likely-duplicate flags and student documents (STU-02, STU-03, STU-05). Results extras: Nursery and Kindergarten ratings (RES-10), corrections after release (RES-06), grades from the old school (RES-11), transcripts (RES-07). Finance approvals and reports: fee reductions, bill cancellations, arrears ageing, collections and day-close history (FIN-09, FIN-11, FIN-12, FIN-15). Announcements with recipient, parts and cost preview before sending, and school messages on the parent and student page (COM-01, COM-03, 13.6.2). Security app recovery: spare codes sign in once, and staff reset a member's app (AUTH-04, AUTH-09). Reports page: class lists by class or section in Excel and CSV, with attendance and money reports in one place (REP-01..06). In-app notices: the bell lists a person's notices with an unread badge, and grade, finance and support events drop one for the right people. Full data export (EXP-01/02): one ZIP of every school table as CSVs, built by the worker, downloaded once within 24 hours behind the security-code check.

**Step 2 — make it safe to run for real**
1. Test SMS on the live networks: send to Orange and Lonestar MTN phones through Orange and Twilio, and record the results in D66 (needs accounts and credit).
2. Try file storage against the live bucket: upload, download and expiry of a link; record it in D67.
3. Build the images and run them once on a staging server (Caddy, TLS certificate, the CI workflow on GitHub); record it in D68. Also set up the wildcard DNS record and try on-demand certificates for two school addresses; record it in D72. Set up the uptime monitor and the nightly backup.
5. Create the Sentry project and set `ERROR_TRACKING_DSN` on the server.
6. Upgrade zod to 4 and React Router to 7, and remove the two audit exceptions (D69), by 31 Jan 2027.

**Step 3 — remaining phases for release 1** (each with tests, screens and docs)
3. Upgrade zod to 4 and React Router to 7 (D69), by 31 Jan 2027.
Then go-live hardening (M6): load test, security review, accessibility check, training material, onboarding checklist.

## 3. Definition of done for each feature

Spec requirement IDs in the route summary; Zod schemas in `packages/shared`; permission and feature on the route; RLS-safe queries through `ctx.tx`; audit entry; API tests for happy path, permission, tenant and feature-off; screen with loading, empty and error states; words in `en.ts` passing `check:words`; `pnpm verify` green.
