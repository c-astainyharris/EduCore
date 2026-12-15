# Implementation roadmap

Status as of this scaffold (December 2026). "Built" means code plus automated tests in this repository. "Screen" means a working page in `apps/web`. "Planned" routes exist in the registry and answer 501 after every access check (see `api-routes.md`).

## 1. What is built now

| Area | API | Screen | Tests |
|---|---|---|---|
| Sign in, security code, choose school, sign out, `/auth/me` | Built | Built (staff, parent, student sign-in) | API + e2e |
| Tenant isolation, RLS, roles, permission union, no escalation | Built | Role-aware menus | API + unit |
| Feature switches and plans (with read-only grace) | Built | School plan page; EduCore team switches | API + unit |
| Students: search, profile (scoped), new student + approval with number | Built | Built | API |
| School years, levels (add), subjects (list) | Read + add level | Built | — |
| Attendance: sections, roster, idempotent roll, version conflicts, absence SMS rules | Built | Built, offline outbox and conflict screen | API + web unit + e2e |
| Gradesheets: create, tests, scores, send, send back, release, frozen after release | Built | Built | API + e2e |
| Payments: record (idempotent), oldest-bill allocation per currency, receipt number, statement, cancellation request + approval, day close | Built | Fees page, approvals | API |
| Parent and student pages: children, attendance, released results, bills | Built | Built | API + e2e |
| SMS list, worker sending (console provider), quiet hours | Built | List | Worker unit |
| Print templates: report card, rating card, transcript, receipt | Templates built | Preview with sample data | PDF unit + e2e |
| Plain-English words and checks | Built | All screens use word keys | `check:words`, unit |

## 2. Next steps, in order

**Step 1 — finish what schools need in the first term (release 1 must-haves)**
1. Staff accounts: add staff by phone, set-up codes, disable, reset codes (STF-01/02/07, AUTH-07). Account set-up page already exists and waits for `/auth/activate`.
2. Parent and student invitations and sign-in slips (PRT-01..04), parent SMS password reset (AUTH-10).
3. Fee structures and bills, bulk bills as a worker job (FIN-01..03); payment checking for non-cash (FIN-05); receipt PDF download.
4. Enrollment changes: move section, transfer out, withdraw (STU-10/11); edit student and parents (STU-07..09).
5. Results page: period and semester results, rank, broadsheet view (RES-05..07).
6. Report card generation from released grades, conduct/progress entry (D53 — needs client confirmation), and download for parents (PRT-09).
7. Teacher assignments screen and class teacher; attendance reports (daily, student, monthly).

**Step 2 — make it safe to run for real**
1. Real SMS provider adapter (Liberian aggregator) with delivery reports.
2. S3 storage for documents, report cards and receipts; signed download links.
3. Production deployment: reverse proxy with TLS and CSP, backups with point-in-time recovery, restore drill, monitoring and alerts.
4. Password reset, support access grants, data export.
5. Longer common-password list; MFA key rotation tool.

**Step 3 — release 2 candidates**
Student import from Excel, year start (rollover), promotions, corrections after release, announcements, delegations, transcripts from history, analytics.

## 3. Definition of done for each feature

Spec requirement IDs in the route summary; Zod schemas in `packages/shared`; permission and feature on the route; RLS-safe queries through `ctx.tx`; audit entry; API tests for happy path, permission, tenant and feature-off; screen with loading, empty and error states; words in `en.ts` passing `check:words`; `pnpm verify` green.
