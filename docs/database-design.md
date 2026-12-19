# Database design

PostgreSQL 16. One database, one schema (`public`) for school data plus `pgboss` for jobs. The SQL migrations in `prisma/migrations/` are the source of truth; `prisma/schema.prisma` is generated from the live database by `pnpm db:schema:sync`.

## 1. Migrations

| Migration | Contents |
|---|---|
| `20261214000001_init` | Extensions (`pg_trgm`, `unaccent`, `btree_gist`, `pgcrypto`), 32 enum types, 71 tables, composite foreign keys, partial unique indexes, `immutable_unaccent()` for name search. |
| `20261214000002_security` | Grants for the three roles, RLS enabled **and forced** on 60 school tables, policies, triggers that protect money and released grades, and `SECURITY DEFINER` platform functions. |
| `20261214000003_reference_data` | System and built-in roles with fixed IDs, their permissions, plans and plan features (generated from `packages/shared` by `scripts/generate-reference-data-sql.ts`). |
| `20261215000001_account_codes` | One-time staff set-up and reset codes (`account_codes`), hashed, no RLS (like `sessions`: used before sign-in), never deletable by the app role. |
| `20261216000001_comment_one_per_term` | Unique index on `comments (student_id, scope, scope_id, kind)`: one teacher remark per student per period and one principal remark per semester (RES-09). Index only; no data changed. |
| `20261216000002_summer_school` | New table `summer_school_results` (one mark per student, year and subject; 0–100), forced RLS like every school table, no delete for the app role. New table only. |
| `20261216000003_year_starts` | New table `year_starts` (one row per year start run: years, chosen sections, counts, skipped students), one running run per pair of years, forced RLS, no delete for the app role. New table only. |
| `20261222000001_school_domains` | School web addresses and sign-in branding (D72, `docs/domain-management.md`). New platform table `school_domains` (subdomains now, custom domains later; no RLS because it is read before a school is known; a check refuses an active custom domain in Release 1), new school table `school_branding` (forced RLS), new nullable `sessions.site_school_id`, and `backfill_school_subdomains()`, run once to give every existing school its code as a subdomain and report the ones it could not. New tables and one nullable column; nothing existing is changed or removed. |

Rules for new migrations:
- Add a new folder with a later timestamp; never edit an applied migration (the runner stores a SHA-256 checksum and refuses a changed file).
- No destructive change (drop, narrowing type, data rewrite) without a written reason in the migration header and a backup step in the release notes.
- Run `pnpm db:migrate`, then `pnpm db:schema:sync` and `pnpm db:generate`, and commit the regenerated `schema.prisma`.

`pnpm db:migrate` applies migrations as `educore_owner` and records them in `_prisma_migrations` in the same format Prisma uses, so `pnpm db:status` (Prisma) agrees with it. `pnpm db:migrate:prisma` (`prisma migrate deploy`) also works where the Prisma engines can be downloaded.

## 2. Roles (spec 18.2)

| Role | Used by | Rights |
|---|---|---|
| `educore_owner` | migrations | Owns all tables. Not superuser. |
| `educore_app` | API and worker | `SELECT/INSERT/UPDATE/DELETE` on school tables as allowed per table; **cannot bypass RLS**, owns no tables. `audit_logs` is insert-only. |
| `educore_readonly` | reports and support queries | `SELECT` only, still under RLS. |

## 3. Tenant isolation

- Every school table has `school_id uuid NOT NULL`. Child tables use a **composite foreign key** `(school_id, parent_id) → parent(school_id, id)`, so a row can never point at another school's row even through a bug.
- Policies use helper functions `app_school_id()` and `app_user_id()`, which read `current_setting('app.school_id', true)` with `NULLIF`. With no school set, the policies match nothing: **RLS fails closed**.
- `school_memberships` has an extra policy so a user can read their own memberships before a school is chosen.
- `school_domains` (D72) has `school_id` but no RLS, like `support_grants`: the API must look an address up before it knows the school. It holds only public addresses and is written only by EduCore team routes. `school_branding` is a normal forced-RLS school table; the public sign-in page reads it with `app.school_id` set to the school found from the address.
- Tests: `apps/api/test/rls.test.ts` checks every table with `school_id` has RLS enabled and forced, and that the app role cannot bypass it; `tenant.test.ts` checks cross-school reads and writes are refused.

## 4. Main table groups

| Group | Tables (examples) |
|---|---|
| Platform | `schools`, `school_domains` (D72), `plans`, `plan_features`, `school_features`, `platform_audit_logs`, `support_grants` |
| People and access | `users`, `sessions` (`site_school_id`, D72), `school_branding` (D72), `mfa_recovery_codes`, `school_memberships`, `roles`, `role_permissions`, `membership_roles`, `school_role_labels`, `delegations`, `rate_limits` |
| Academic set-up | `academic_years`, `semesters`, `marking_periods`, `calendar_days_off`, `levels`, `classes`, `sections`, `subjects`, `class_subjects`, `grading_schemes`, `teacher_assignments` |
| Students | `students`, `guardians`, `student_guardians`, `admissions`, `enrollments`, `student_documents`, `student_transfers_out`, `promotion_decisions`, `imports` |
| Attendance | `attendance_sessions` (one per section and day, with `version`), `attendance_records` |
| Grades | `gradesheets` (draft → submitted → returned/released), `assessments`, `assessment_scores`, `gradesheet_ratings`, `gradesheet_events`, `transfer_grades`, `student_results`, `student_period_marks` (conduct/progress, D53), `corrections`, `report_cards`, `comments` |
| Money | `fee_structures`, `fee_items`, `invoices`, `invoice_items`, `discounts`, `payments`, `payment_allocations`, `receipts`, `payment_reversals`, `invoice_void_requests`, `day_closes`, `day_close_lines`, `document_counters` |
| Messages and records | `announcements`, `sms_messages`, `sms_message_events` (state history, COM-02), `ops_status` (worker heartbeat, last backup and restore test; no school data, D68), `sessions.support_grant_id` and `support_grants.hours`/`revoked_by` (support access, D71), `sms_provider_refs` (provider id → school and message, ids only; D66), `portal_invites`, `portal_download_logs`, `audit_logs`, `data_export_logs`, `consent_records`, `files` (storage key, type, size, SHA-256, scan status; used by `receipts.file_id`, `report_cards.file_id`, `imports.file_id` and `error_file_id`; D67), `idempotency_keys` |

## 5. Money rules in the database

- Amounts are `bigint` **minor units** (cents). Currency is `currency_code` (`LRD` or `USD`). There is no exchange rate anywhere; totals are always per currency.
- A trigger refuses an allocation whose payment and invoice currencies differ (`CURRENCY_MISMATCH`).
- Payments, allocations and invoice items cannot be updated or deleted. Mistakes are fixed by a cancellation (reversal) that another person approves.
- A receipt can only have `voided_at` set, once.
- Receipt, bill and admission numbers come from `document_counters` with `INSERT … ON CONFLICT DO UPDATE … RETURNING`, which gives gap-free numbers under concurrency (test T10: 50 parallel payments).

## 6. Grade rules in the database

- A released gradesheet's scores cannot change unless `app.correction_id` names an approved correction.
- Locked marking periods refuse changes.
- Only the owner may hold owner-reserved permissions; a role given to a membership must belong to the same school; `self_approved` is allowed only when the school's single-approver mode is on.

## 7. Feature switches

Feature rows are written only through `platform_set_feature()` (`SECURITY DEFINER`; the app role has no direct write on `school_features`). It stores the state, the end date, the reason and who made the change. Before calling it, the API checks dependencies with `checkSwitch()` from `packages/shared` and writes the change to `platform_audit_logs` in the same transaction. `platform_expire_features()` ends grace periods.

## 8. Seed data (development only)

`pnpm db:seed` loads two clearly fictional schools (Sample Hope Academy, Riverside Model School) with made-up Liberian names. It refuses to run when `NODE_ENV=production` and is never called by migrations. Accounts are listed in the README.
