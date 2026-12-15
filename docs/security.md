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
| Brute force | 20 failed sign-ins per IP per 15 min; account locked 15 min after 5 failures; 10 failed security codes; 300 requests/min per user | `security/rateLimit.ts` | `auth.test.ts` |
| Permissions | Closed permission list; union of roles with scopes (`own`, `billing`, `all`); owner-reserved powers; no escalation (you cannot grant what you do not hold); nobody changes their own roles | `packages/shared/permissions.ts`, `roles` module, DB triggers | `permissions.test.ts`, shared tests |
| Separation of duties | Person who records/asks cannot approve (payment cancellation, grade release) unless single-approver mode, which is marked on the record | `finance`, `grades` modules, DB check | `finance.test.ts`, `grades.test.ts` |
| Money integrity | Integer minor units; no LRD/USD mixing (trigger); payments immutable; idempotent writes; gap-free counters | migrations, `finance` module | `finance.test.ts` (T8–T15) |
| Released grades | Frozen unless an approved correction is named; locked periods | DB triggers | `grades.test.ts` (T7) |
| Audit | Append-only `audit_logs` (app role has no UPDATE/DELETE); written in the same transaction as the change | `audit/audit.ts` | `rls.test.ts`, `auth.test.ts` |
| Headers | API answers carry `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, COOP, `Cache-Control: no-store`, and HSTS when `COOKIE_SECURE=true`; CORS only for `ALLOWED_ORIGINS` | `apps/api/src/app.ts` | — |
| Logging | pino with redaction of cookies, authorization, passwords, codes and tokens; request ID on every line | `app.ts` | — |
| PDFs | Values HTML-escaped; only `data:image/png|jpeg` images; signature lines and stamp area always blank | `packages/pdf` | `templates.test.ts` |
| Seed | Refuses `NODE_ENV=production`; fictional data only | `prisma/seed` | — |
| Frontend | No secrets or `VITE_*` keys; service worker never caches API answers; offline data keyed by user and cleared on sign-out | `apps/web` | `sync.test.ts` |

## 2. Secrets

`SESSION_PEPPER` and `MFA_ENCRYPTION_KEY` must be unique per environment and kept in the server's secret store, never in the repository. Rotating `MFA_ENCRYPTION_KEY` needs a re-encryption script (planned; the stored format `v1:iv:tag:ct` carries a version for this). Rotating `SESSION_PEPPER` signs everyone out.

## 3. Planned (not built yet)

- Password reset codes and parent SMS reset (AUTH-07, AUTH-10) — routes answer 501.
- EduCore support access grants (PLAT-04) and the support audit view.
- File uploads to S3 with virus scanning and signed URLs (STU-05).
- Full data export with MFA and single-use links (EXP-01/02).
- Re-encryption tool for MFA secrets; key rotation runbook.
- A longer common-password list (currently a short built-in list).
- Production reverse proxy configuration (TLS and the CSP header for the web app's static files) — in the roadmap, not in this repository yet.

## 4. Reporting a problem

Security problems go to the EduCore team lead directly, not to a public issue tracker.
