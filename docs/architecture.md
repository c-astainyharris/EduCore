# Architecture

EduCore Liberia is one multi-school web application. Every school's records live in the same PostgreSQL database, kept apart by row-level security (RLS). This document describes the code layout, the request pipeline and the background jobs. It follows the technical specification v4.2 (sections 4, 15, 16, 18 and 21).

## 1. Monorepo layout (pnpm workspaces)

| Folder | What it holds |
|---|---|
| `apps/web` | React 18 + Vite + TypeScript + Tailwind PWA. Staff app, parent page, student page and EduCore team pages. Offline attendance in IndexedDB. |
| `apps/api` | Node 22 + Express 5 JSON API under `/api/v1`. Every route is declared in one registry with its feature and permission. |
| `packages/observability` | Error reporting to Sentry or similar, with personal details scrubbed (D70). |
| `packages/storage` | File stores (S3-compatible bucket, local folder for development), 5-minute signed links, file type checks and the `files` record. |
| `packages/sms` | SMS provider adapters (console, Orange Liberia, Twilio, fallback), sending rules, delivery-report parsing and Twilio signature check. |
| `apps/worker` | pg-boss worker: SMS sending, receipt PDFs, feature grace expiry, clean-up of expired rows. |
| `packages/shared` | Permissions, roles, features and plans, error codes, Zod schemas, money helpers, UUIDv7, and all plain-English words (`words/en.ts`). Used by web, API and worker. |
| `packages/calc` | Pure calculation code: grading (number and rating), rank, aggregate/average, promotion suggestion, fee allocation, attendance rules. No I/O. |
| `packages/pdf` | Print templates (report card, Nursery/KG rating card, transcript, receipt) as HTML, and a Playwright-based PDF renderer. `@educore/pdf/browser` exports templates only. |
| `packages/db` | Prisma 7 client (driver adapter `@prisma/adapter-pg`), `withTenant()` transaction helper and database error mapping. |
| `packages/config` | Shared TypeScript configs. |
| `prisma/` | SQL migrations (source of truth), generated `schema.prisma`, development seed. |
| `scripts/` | Database set-up, migration runner, reset, schema generation, plain-English check, route catalogue. |
| `tests/e2e` | Playwright browser tests against a running stack. |
| `docs/` | These documents. |

Packages export a `development` condition that points at TypeScript source. The API and worker run with `tsx --conditions=development` in development, and from compiled `dist/` in production. Vite and Vitest resolve the same condition, so there is no build step between editing a package and seeing the change.

## 2. Runtime view

```
Browser (PWA)  ──HTTPS──>  API (Express 5)  ──SQL as educore_app──>  PostgreSQL 16
   │  IndexedDB outbox                │  same transaction: data + audit + job                ▲
   │  (attendance only)               └──── pg-boss send ───> pgboss schema ──> Worker ──────┘
   │                                                                          │  SMS: Orange / Twilio (console in dev)
   └── service worker caches the app shell only (never API answers)           └  S3 storage (planned)
```

- Each school has its own address (`sha.educore.lr`), and the EduCore team uses the platform address. The API reads the `Host` header, finds the school (`apps/api/src/http/site.ts`), shows that school's branded sign-in page and ties new sessions to it. The address never grants access by itself (D72, `docs/domain-management.md`).
- The browser talks only to its own origin. In development Vite proxies `/api` to port 4000. In production a reverse proxy serves `apps/web/dist` and forwards `/api` to the API.
- The API keeps no state in memory between requests. Sessions, rate limits and idempotency keys live in PostgreSQL, so several API processes can run side by side.
- Jobs are written with `pg-boss` **inside the same database transaction** as the business change (`db: { executeSql }` bound to the transaction). If the change rolls back, the job never exists. If the job exists, the change was saved.

## 3. Request pipeline (spec 4.4)

Every route goes through `createHandler()` in `apps/api/src/http/pipeline.ts`, in this order:

0. **Site (D72).** Normalise the `Host` header (forwarded-host headers are ignored) and resolve it to the platform, a school, a suspended school or nothing. An unknown host answers `SITE_NOT_FOUND` on every route except `GET /site`. EduCore team routes exist only on the platform host.
1. **Session.** Read the `__Host-sid` (or `sid` in development) cookie. The database stores only a peppered SHA-256 of the token. Idle and absolute time-outs: staff 8 h / 7 days, parents and students 14 / 30 days. The session must belong to this address: its `site_school_id` must be the host's school (or empty on the platform host), otherwise the request has no session.
2. **Transaction.** Open one transaction and set `app.user_id`. Until a school is set, RLS returns no school rows.
3. **Membership.** Load the user's membership for the chosen school (policy `own_or_tenant` lets a user see their own memberships before `app.school_id` is set).
4. **Tenant.** Set `app.school_id`. From here every query is limited to this school by RLS.
5. **School status and features.** A suspended school is refused. The route's feature must be `on` (or `read_only` for reads).
6. **Permission and MFA.** Resolve the union of the user's role permissions with their scopes. Approval and money powers require a passed security code.
7. **Validation.** Zod schemas for body, query and params. A bad ID answers 404, never 500.
8. **Handler.** Business code using `ctx.tx` (the tenant transaction) only. Modules may not import the root Prisma client (an ESLint rule enforces this).
9. **Audit and jobs** in the same transaction, then commit.

Planned routes run steps 1–7 and then answer `501 NOT_IMPLEMENTED`, so access rules are already tested for them.

## 4. Background jobs (worker)

| Queue | What it does | Status |
|---|---|---|
| `sms.send` | Sends one SMS through Orange or Twilio (fallback to the other), respects quiet hours 20:00–07:00, retries after 1, 5 and 30 minutes; delivery reports come back to the API by webhook | Built (D66) |
| `pdf.receipt` | Renders the receipt PDF and keeps it in file storage; again when the payment is checked or reversed | Built (D67) |
| `features.grace` | Daily 02:15 Africa/Monrovia: ends `read_only` grace periods | Built |
| `maintenance.purge` | Daily 03:40: deletes expired sessions, rate limits and idempotency keys | Built |
| `pdf.report-cards` | Renders one report card version's PDF from its saved snapshot and keeps it | Built (D67) |
| bills, imports, exports | Listed in the queue registry; bills, imports and year start run in the request (D55, D64, D65) | The worker refuses these queues with "not built yet" |

The worker sets `createSchema: false`; the `pgboss` schema is created by `pnpm db:setup` and owned by the application role, so the app role never needs `CREATE` on the database.

## 5. Offline attendance (spec 16.3)

- When online, the attendance page downloads the teacher's sections and rosters and stores them in IndexedDB, keyed by user.
- A roll is always written to the phone's outbox first, with a UUIDv7 operation ID used as the `Idempotency-Key`. Then it is sent.
- The sync engine sends oldest first: applied or duplicate → removed; `VERSION_CONFLICT` → conflict list (keep mine / keep the saved one); 401 → wait for the same user to sign in; other 4xx → failed list, never retried; network or 5xx → back-off 5 s, 30 s, 2 min, 5 min.
- Signing out with unsent rolls asks the user to confirm throwing them away. A different user on the same phone never sees another user's rosters or outbox.

## 6. Production (D68)

```
browser ──HTTPS──▶ Caddy (web image: TLS, security headers, web app files)
   app.educore.lr, *.educore.lr (on-demand certificates; asks the API /internal/tls/allowed)
                     └─ /api/* ──▶ API (app image) ──▶ managed PostgreSQL 16 (point-in-time recovery)
                                    worker (app image): SMS, PDFs, heartbeat ──▶ S3 bucket (files)
nightly: backup (app image) ──encrypted dump──▶ second bucket      monitor ──▶ /api/v1/ops/status
```

Files: `deploy/Dockerfile`, `deploy/Caddyfile`, `deploy/compose.prod.yml`, `.github/workflows/ci.yml`.
How to run it: `docs/runbooks`.

## 7. Configuration

All settings come from environment variables, validated by Zod at start-up (`apps/api/src/config/env.ts`). See `.env.example`. The web app has **no** secrets and no `VITE_*` variables.
