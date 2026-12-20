# Security

This document lists the controls that are **built and tested** in this repository, and those that are still planned. Spec v4.2 section 18 is the full requirement.

## 1. Built and tested

| Area | Control | Where | Test |
|---|---|---|---|
| Tenant isolation | Forced RLS on 60 school tables; app role cannot bypass; fails closed without `app.school_id`; composite foreign keys | `migrations/…_security`, `packages/db` `withTenant()` | `rls.test.ts`, `tenant.test.ts` (T1, T2, T22) |
| Database roles | `educore_owner` (migrations), `educore_app` (runtime, no ownership), `educore_readonly` | `scripts/db-setup.ts` | `rls.test.ts` |
| Passwords | Argon2id (m=19456 KiB, t=2, p=1), minimum 10 characters, small common-password list | `apps/api/src/security/passwords.ts` | `auth.test.ts` |
| Sessions | Random 256-bit token; database stores peppered SHA-256 only; `__Host-sid` cookie, `HttpOnly`, `SameSite=Lax`, `Secure` in production; idle and absolute time-outs; rotation on sign-in and MFA; revoke on role change | `security/sessions.ts` | `auth.test.ts` |
| MFA | TOTP (RFC 6238, ±1 step) with node:crypto; secrets encrypted with AES-256-GCM (`MFA_ENCRYPTION_KEY`); 10 one-time recovery codes; required for approval and money powers | `security/mfa.ts`, pipeline step 6 | `auth.test.ts` |
| CSRF | Double-submit: `X-CSRF-Token` must equal the session's token on every non-GET | `pipeline.ts` | `auth.test.ts` |
| Account codes | 8-digit one-time codes for staff, parent and student set-up and forgotten passwords (sign-in slips are printed once and never stored); peppered SHA-256 only; one open code per person; expire (72 h / 24 h); dead after 5 wrong tries; same answer for unknown person and wrong code; using one signs the person out everywhere; SMS copy masked after sending; app role cannot delete codes | `modules/staff/codes.ts`, `/auth/activate`, migration `…_account_codes` | `staff.test.ts` |
| Environment | The project's `.env` wins over machine-wide variables (a stray Windows `DATABASE_URL` cannot point the app at another database); a note is printed when it does | `load-dotenv.ts` | — |
| Brute force | 20 failed sign-ins per IP per 15 min; account locked 15 min after 5 failures; 10 failed security codes; 300 requests/min per user | `security/rateLimit.ts` | `auth.test.ts` |
| Permissions | Closed permission list; union of roles with scopes (`own`, `billing`, `all`); owner-reserved powers; no escalation (you cannot grant what you do not hold); nobody changes their own roles | `packages/shared/permissions.ts`, `roles` module, DB triggers | `permissions.test.ts`, shared tests |
| Separation of duties | Person who records/asks cannot approve (payment cancellation, grade release) unless single-approver mode, which is marked on the record | `finance`, `grades` modules, DB check | `finance.test.ts`, `grades.test.ts` |
| Money integrity | Integer minor units; no LRD/USD mixing (trigger); payments immutable; idempotent writes; gap-free counters | migrations, `finance` module | `finance.test.ts` (T8–T15) |
| Released grades | Frozen unless an approved correction is named; locked periods | DB triggers | `grades.test.ts` (T7) |
| Audit | Append-only `audit_logs` (app role has no UPDATE/DELETE); written in the same transaction as the change | `audit/audit.ts` | `rls.test.ts`, `auth.test.ts` |
| Headers | API answers carry `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, COOP, `Cache-Control: no-store`, and HSTS when `COOKIE_SECURE=true`; CORS only for `ALLOWED_ORIGINS` | `apps/api/src/app.ts` | — |
| Logging | pino with redaction of cookies, authorization, passwords, codes and tokens; request ID on every line | `app.ts` | — |
| PDFs | Values HTML-escaped; only `data:image/png|jpeg` images; signature lines and stamp area always blank | `packages/pdf` | `templates.test.ts` |
| Parent phone changes | The school changes only where messages go; a parent's sign-in number is never changed by staff (D57), so a staff member cannot point SMS password reset at a new phone. Phone, name and birth-date changes need a reason and are audited with before and after values (STU-09) | `students/changes.ts` | `enrollment.test.ts` |
| Student who died | Their own sign-in is turned off and their sessions ended; staff accounts are never touched by this path | `students/changes.ts` | — |
| Report cards | Class lists and printing need report.read for the whole school, checked on the server; teachers (own classes only) are refused. Students and parents reach only cards of students they may see, after the release delay; every opening is written to `portal_download_logs` | `grades/reportCards.ts`, `portal/routes.ts` | `reportcards.test.ts` |
| Report downloads | Excel and CSV of attendance lists are logged in `data_export_logs` (who, what, rows); CSV cells starting with = + - @ or a tab get a leading apostrophe so a spreadsheet does not run them | `http/tableExport.ts` | `attendance-reports.test.ts` |
| Spreadsheet import | Request bodies are limited to 1 MB, except `POST /imports` (7 MB, for a 5 MB file as base64); larger gives IMPORT_TOO_LARGE. Files over 5,000 rows are refused. The file is read as data only: formula cells are kept as their text and never run, and the rows-to-fix download uses the same CSV guard. Only principal, vice principal and registrar hold `import.run` | `app.ts`, `students/import.ts` | `import.test.ts` |
| SMS delivery reports | No session or cookie. Orange: the address carries `SMS_WEBHOOK_TOKEN` (24+ characters, compared in constant time; wrong token → 404). Twilio: `X-Twilio-Signature` checked over `PUBLIC_API_URL` + path and the form fields (wrong → 403). Without the setting, the address does not exist. A report changes only the message whose provider id it names, inside that message's school; the lookup table holds ids only and rows can be written only inside their own school. Logs hold provider and ids, never phone numbers or text. Provider keys live only in the worker's environment | `messaging/webhooks.ts`, `packages/sms`, migration `…_sms_delivery` | `sms-delivery.test.ts`, `providers.test.ts` |
| Files and download links | Private bucket; type read from the bytes (PDF, JPEG, PNG, XLSX only), size limits, SHA-256; keys carry no personal details; links made only after the route's permission check (staff permission, or the parent's own child for the portal, logged), valid 5 minutes, sent as attachments; local-store links are HMAC-signed and served with `nosniff`, `no-store` and a sandbox CSP; the local store is refused in production; uploaded files are marked not scanned and never shown in the browser | `packages/storage`, `files/links.ts` | `storage.test.ts`, `files.test.ts` |
| Seed | Refuses `NODE_ENV=production`; fictional data only | `prisma/seed` | — |
| Frontend | No secrets or `VITE_*` keys; service worker never caches API answers; offline data keyed by user and cleared on sign-out | `apps/web` | `sync.test.ts` |

## 2. Secrets

`SESSION_PEPPER` and `MFA_ENCRYPTION_KEY` must be unique per environment and kept in the server's secret store, never in the repository. Rotating `MFA_ENCRYPTION_KEY` needs a re-encryption script (planned; the stored format `v1:iv:tag:ct` carries a version for this). Rotating `SESSION_PEPPER` signs everyone out.

## 3. Planned (not built yet)

- Changing your own password while signed in (AUTH-02) — the route answers 501.
- Parent SMS codes are limited to 3 per phone and 10 per network address per hour.
- SMS providers are built but not yet tested on the live Liberian networks (D66).
- A parent changing their own sign-in number, with a code sent to the new number (D57).
- EduCore support access grants (PLAT-04) and the support audit view.
- File uploads to S3 with virus scanning and signed URLs (STU-05).
- Full data export with MFA and single-use links (EXP-01/02).
- Re-encryption tool for MFA secrets; key rotation runbook.
- A longer common-password list (currently a short built-in list).
- Production reverse proxy configuration (TLS and the CSP header for the web app's static files) — in the roadmap, not in this repository yet.

## 4. Reporting a problem

Security problems go to the EduCore team lead directly, not to a public issue tracker.
