# Decisions and assumptions

Decisions taken while building the scaffold, and assumptions that need the client's confirmation. Numbering continues the spec's decision log (D-numbers) where the spec already has one.

## 1. Waiting for client confirmation

| # | Question | What the scaffold does now |
|---|---|---|
| D53 | Conduct/Behavior and Progress marks (E, G, S, I, U) per period, Days Present/Absent rows, Nationality, Reason for Transfer, and the promotion statement (Promoted to / Condition in / Retained in / Not to Return) — these come from the Liberian samples you sent but were not in spec v4.2. | Tables (`student_period_marks`, `student_transfers_out`, `promotion_decisions`) and print templates support them. No entry screen yet. Remove or keep after confirmation. |
| A1 | Sample report card printed an Aggregate of 1053; the subject grades add to 1058. | EduCore adds the grades (1058 → average 81.4). Hand-added totals on paper may differ. |
| A2 | Default pass mark 70 and grade bands A 90+, B 80+, C 70+, D 60+, F below 60. (D is below the pass mark.) | Stored per grading scheme; schools can change them. Confirm the national default. |
| A3 | Semester average = (P1 + P2 + P3 + Exam) ÷ 4; yearly average = mean of the two semesters. | Implemented in `packages/calc` with exam weight 0.25 configurable. |
| A4 | Absence SMS cut-off 16:00 (same day) and quiet hours 20:00–07:00. | School setting (cut-off) and worker rule (quiet hours). |
| A5 | Parent page in the Standard plan; student page in the Full plan. | `PLANS` in `packages/shared/features.ts` (D52). |
| A6 | Students see fees only when the school allows it. | School setting `students_see_fees`, off by default. |
| A7 | Released grades appear to parents after a delay the school sets (0–72 hours). | Setting `portal_release_delay_hours`, default 0. |

## 2. Technical decisions

| Decision | Why | Consequence |
|---|---|---|
| **SQL-first migrations.** Hand-written SQL in `prisma/migrations` is the source of truth; `schema.prisma` is generated from the database. | RLS policies, triggers, composite keys, partial indexes and `SECURITY DEFINER` functions cannot be expressed in the Prisma schema. | Never run `prisma migrate dev` or `prisma db push` (they would try to "fix" drift). Use `pnpm db:migrate`, then `pnpm db:schema:sync`. |
| Prisma 7 Rust-free client with `@prisma/adapter-pg`. | Smaller install, no native engine at runtime, works on Windows and Linux alike. | Models have no relation fields (generated from tables); joins are explicit queries. Field names stay snake_case. |
| Own migration runner (`scripts/db-migrate.ts`) writing Prisma-compatible `_prisma_migrations` rows. | Works without downloading Prisma engines (blocked in the build sandbox), applies each file in one transaction as `educore_owner`. | `prisma migrate status/deploy` still work against the same history. |
| Jobs in PostgreSQL (pg-boss), sent in the business transaction. | One database to back up; no lost or orphan jobs. | Very high SMS volume may later need a dedicated queue. |
| Sessions in the database (hashed tokens), not JWT. | Immediate sign-out and revocation on role change. | One indexed lookup per request. |
| UUIDv7 IDs generated in the app. | Time-ordered (good indexes), safe to create offline. | — |
| Money as integer minor units, two currencies, no exchange. | Spec D10: LRD and USD are separate debts. | Reports show two totals. |
| Plain-English words in `packages/shared` used by API, worker, PDFs and screens. | One place to check and later translate. | Literal text in JSX fails `check:words`. |
| Planned routes answer 501 after access checks. | Access rules are tested before features exist; the UI can show "not ready" honestly. | `api-routes.md` shows 55 built / 110 planned. |
| Offline only for attendance. | Spec 16.3: the one daily task that must work without data. | Other pages need a connection. |
| Report card/transcript layout follows the client's Liberian samples. | Schools and the Ministry recognise them. | A4 landscape report card, portrait transcript with back page. |

## 3. Known gaps in this scaffold (honest list)

- The SMS provider is a console stub; no real messages are sent.
- S3 storage is configured in Docker but not used by code yet.
- Receipt and report-card PDFs need Playwright Chromium on the worker machine; without it only HTML is produced.
- The common-password list is short.
- Class/section editing, teacher assignment, fee set-up and bills, imports and year start are planned, not built.
- Docker Compose was written but **not run in the build sandbox** (no Docker there). Everything else in the README was run.
- The production reverse proxy, backups and monitoring are not in this repository.
