# EduCore Liberia

School records for Liberian schools: students, attendance (works offline), gradesheets, report cards, transcripts, fees in US$ and L$ kept apart, and parent and student pages. Many schools share one system; each school sees only its own records.

This repository is the release 1 scaffold built from the technical specification v4.2. It runs end to end on seeded, made-up data. What is built and what is still planned is listed honestly in [docs/implementation-roadmap.md](docs/implementation-roadmap.md).

| | |
|---|---|
| Web | React 18, Vite 6, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Lucide, PWA with offline attendance (IndexedDB) |
| API | Node 22, Express 5, Prisma 7 (driver adapter), PostgreSQL 16 with forced row-level security |
| Worker | pg-boss jobs: SMS, receipt PDFs, feature grace periods, clean-up |
| Tests | Vitest, Supertest-style API tests against a real database, Playwright, ESLint, Prettier, plain-English checks |

## 1. What you need

- **Node.js 22** (22.12 or newer). Check with `node -v`.
- **pnpm 10.** Install it once (see step 0 below). Check with `pnpm -v`.
- **Docker Desktop** (for PostgreSQL). Or your own PostgreSQL 16; then change the URLs in `.env`.
- Git.

## 2. First-time set-up

### Step 0 — install pnpm (once per computer)

If `pnpm -v` says *"'pnpm' is not recognized"*, install it with npm (comes with Node), then **close and reopen the terminal**:

```bat
npm install -g pnpm@10.28.0
pnpm -v
```

(`corepack enable` also works, but on Windows it needs a terminal opened with *Run as administrator*.)

Run these from the repository folder. Pick your terminal.

### Windows PowerShell

```powershell
pnpm install
Copy-Item .env.example .env
pnpm db:up
pnpm db:generate
pnpm db:setup
pnpm db:migrate
pnpm db:seed
```

### Windows Command Prompt (CMD)

```bat
pnpm install
copy .env.example .env
pnpm db:up
pnpm db:generate
pnpm db:setup
pnpm db:migrate
pnpm db:seed
```

### macOS / Linux

```bash
pnpm install && cp .env.example .env
pnpm db:up
pnpm db:generate && pnpm db:setup && pnpm db:migrate && pnpm db:seed
```

What these do:

| Command | What it does |
|---|---|
| `pnpm db:up` | Starts PostgreSQL 16 in Docker on **port 5433** (`docker/compose.yml`). |
| `pnpm db:generate` | Generates the Prisma client from `prisma/schema.prisma`. |
| `pnpm db:setup` | Creates the database roles `educore_owner`, `educore_app`, `educore_readonly`, the `educore` database, extensions and the job schema. Safe to run again. |
| `pnpm db:migrate` | Applies the SQL migrations as `educore_owner`. |
| `pnpm db:seed` | Loads made-up development data. Refuses to run when `NODE_ENV=production`. |

`pnpm db:init` runs `db:setup`, `db:migrate` and `db:seed` in one go. (Do not type `pnpm setup`: that is a built-in pnpm command that changes your PATH.)

## 3. Run it

Open three terminals (PowerShell or CMD, the commands are the same):

```bat
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

Or all at once: `pnpm dev`.

- Web app (platform address: EduCore team, and sign-in with the school chooser): http://localhost:5173
- Sample Hope Academy's own address, with its sign-in branding: http://sha.localhost:5173
- Riverside Model School's own address: http://rms.localhost:5173
- API: http://localhost:4000/api/v1/healthz

Each school has its own web address (D72, `docs/domain-management.md`). On a school's address only
that school's members can sign in. Chrome, Edge and Firefox open `*.localhost` on this computer
without any set-up. If yours does not, add `127.0.0.1 sha.localhost rms.localhost` to your hosts
file.

### Development accounts (made-up people)

Password for every account: **`EduCore-Dev-2027!`**

Some accounts ask for a **security code**. Get the current code with `pnpm dev:code`, or add the key `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP` to an authenticator app.

| Sign in with | Who | Roles | Security code |
|---|---|---|---|
| `0770000001` or `team@educore.example` | EduCore Team Admin | EduCore team (Schools and Plans pages, no school menus) | Yes |
| `0770000010` | Martha K. Sumo | Owner, Sample Hope Academy (SHA, Full plan) | Yes |
| `0770000011` | Joseph T. Kollie | Principal, SHA | Yes |
| `0770000012` | Grace M. Doe | Vice Principal and Teacher, SHA | No |
| `0770000013` | Patience W. Flomo | Registrar **and** Finance Officer, SHA | Yes |
| `0770000014` | Emmanuel B. Tarr | Finance Officer, SHA | Yes |
| `0770000020` | Samuel K. Johnson | Teacher (class teacher of Grade 7, Maths and English) | No |
| `0770000021` | Moses D. Sackie | Teacher, SHA | No |
| `0770000022` | Comfort Y. Kamara | Nursery teacher, SHA | No |
| `0770000050` | Rebecca S. Toe | Parent of Aaron Toe (Grade 7) and Little M. Toe (K1). Use **Parent sign in**. | No |
| `SHA-2026-0013` | Peter W. Doe | Student, Grade 10. Use **Student sign in**. | No |
| `0770000060` | Thomas G. Yarkpawolo | Owner, Riverside Model School (RMS, Standard plan) | Yes |
| `0770000061` | Annie B. Freeman | Teacher, RMS | No |

**School addresses and branding:** as the owner, open *Sign-in page* under Set-up to choose the layout, colour, welcome text and logo; the preview shows the result. As the EduCore team, the Schools page shows each school's address and can change it or turn it off. `pnpm ops:domains-report` lists schools with no working address.

**Adding real staff:** sign in as the owner, open *Staff and roles* and choose *Add staff*. EduCore shows a one-time set-up code and sends it by SMS (with `SMS_PROVIDER=console` the SMS only goes to the worker log). The new person opens *Set up account* on the sign-in page, types their phone, the code and a new password.

**Inviting parents and students:** sign in as the principal (`0770000011`), open *Parent and student sign-in*, choose a class and *Invite the whole class*. Print the sign-in slips (four to an A4 page) and send them home. Parents can also use *Forgot your password? Get a code by SMS* on the parent sign-in page.

Phone numbers can be typed as `0770 000 020` or `+231770000020`.

## 4. Checks

```bat
pnpm lint
pnpm check:words
pnpm typecheck
pnpm test
pnpm build
```

`pnpm verify` runs all five in order.

- `pnpm test` runs unit tests (shared, calc, pdf, web, worker) and the API tests. The API tests **drop and rebuild** a separate database called `educore_test` from the real migrations and seed, so they need PostgreSQL running. Your development data is not touched.
- `pnpm check:words` fails on banned words (for example "Bursar", "Marksheet", "submit"), sentences that are too long, or literal text in screens instead of word keys.

### Browser tests (Playwright)

Start the API and the web app first (section 3), then:

PowerShell:
```powershell
pnpm exec playwright install chromium
pnpm test:e2e
# against another address:
$env:E2E_BASE_URL="http://localhost:4173"; pnpm test:e2e
```

CMD:
```bat
pnpm exec playwright install chromium
pnpm test:e2e
set E2E_BASE_URL=http://localhost:4173
pnpm test:e2e
```

To use Chrome that is already installed instead of downloading Chromium: PowerShell `$env:PW_CHANNEL="chrome"`, CMD `set PW_CHANNEL=chrome`.

## 5. Everyday commands

| Command | What it does |
|---|---|
| `pnpm db:reset` | Drops and rebuilds the development database, then seeds it. Refused in production. |
| `pnpm ops:backup` | Nightly encrypted backup to the backup bucket (D68; `docs/runbooks/backups.md`). |
| `pnpm ops:restore-drill` | Monthly restore test (T11): restores the newest backup into a new database and checks it. |
| `pnpm ops:backup-keys <folder>` | Makes the backup key pair. The private key stays off the server. |
| `pnpm ops:rotate-mfa-key` | Re-encrypts staff security-code secrets with a new key (D70; `docs/runbooks/rotate-secrets.md`). |
| `pnpm db:status` | Shows applied migrations (Prisma). |
| `pnpm db:schema:sync` | Rewrites `prisma/schema.prisma` from the database after a new migration. Then run `pnpm db:generate`. |
| `pnpm docs:routes` | Prints the API route list (used for `docs/api-routes.md`). |
| `pnpm format` | Formats the code with Prettier. |
| `pnpm db:down` | Stops PostgreSQL (data kept). `docker compose -f docker/compose.yml down -v` also deletes the data. |

**Never run `prisma migrate dev` or `prisma db push`.** The SQL migrations hold row-level security, triggers and functions that Prisma cannot describe; those commands would try to undo them. See [docs/database-design.md](docs/database-design.md).

## 6. Production build

```bat
pnpm install --frozen-lockfile
pnpm build
pnpm db:migrate
pnpm start:api
pnpm start:worker
```

For a real server use the images and Caddy set-up in `deploy/` and follow `docs/runbooks/deploy-and-rollback.md` (backups, monitoring and the other runbooks are next to it). Without Docker: serve `apps/web/dist` as static files with the headers in `deploy/Caddyfile`, and forward `/api` to the API (same origin). Set `NODE_ENV=production`, `COOKIE_SECURE=true`, a new `SESSION_PEPPER` and `MFA_ENCRYPTION_KEY`, and real database passwords. Do not run `pnpm db:seed` in production (it refuses anyway).

For receipt and report-card PDFs the worker machine needs Chromium: `pnpm --filter @educore/pdf exec playwright install --with-deps chromium` (or set `PDF_BROWSER_CHANNEL=chrome` where Google Chrome is installed).

**Files (D67).** Set `STORAGE_DRIVER=s3` and the `STORAGE_*` bucket settings (see `.env.example`). The bucket must be private: no public access. In development the default `local` store keeps files in the `.storage` folder of the project.

**Sending real SMS (D66).** In `.env` on the server set `SMS_PROVIDER=orange` (and `SMS_FALLBACK_PROVIDER=twilio` if you have a Twilio account), fill in the provider keys, `PUBLIC_API_URL` and `SMS_WEBHOOK_TOKEN` (see `.env.example`). Then:

1. Ask Orange (developer.orange.com, SMS Liberia) to send delivery reports to `https://<your API address>/api/v1/webhooks/sms/orange/<SMS_WEBHOOK_TOKEN>`, and to approve your sender name.
2. Twilio needs nothing more: each message tells Twilio where to report.
3. Send a test absence SMS to an Orange phone and a Lonestar MTN phone, and check *Messages* shows *Delivered*. Click a message to see each step.

If Orange is down, the fallback takes messages on its own. To switch the main provider, change `SMS_PROVIDER` and restart the worker.

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| `port 5433 is already allocated` | Another program uses 5433. Change the left number in `docker/compose.yml` (`"5434:5432"`) and in `.env`. |
| `password authentication failed for user "educore_app"` | Run `pnpm db:setup` again; it resets role passwords from `.env`. |
| `Cannot find module '…/generated/prisma/…'` | Run `pnpm db:generate`. |
| Security code is refused | The computer clock must be right (codes change every 30 seconds). Run `pnpm dev:code` again. |
| Sign-in says "Too many tries" | Wait 15 minutes, or run `pnpm db:reset`. |
| `'pnpm' is not recognized` | Run `npm install -g pnpm@10.28.0`, then close and reopen the terminal. |
| `pull access denied` from Docker | Use `pnpm db:up` (PostgreSQL only, from `docker/compose.yml`). |
| `failed to read …\.env: key cannot contain a space` | You ran `docker compose` in the project folder, so Docker read the app's `.env`. Use `pnpm db:up` instead. |
| `'prisma' is not recognized` or `'tsx' is not recognized` | `pnpm install` did not finish. Run `pnpm install` again until it ends with `Done`. |
| `ECONNRESET` or `ERR_SOCKET_TIMEOUT` during install | Slow or broken internet. Run `pnpm install` again; finished downloads are kept, so each try gets further. |
| PowerShell says scripts are disabled | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use CMD. |

## 8. Documents

- [Architecture](docs/architecture.md)
- [Database design](docs/database-design.md)
- [API design](docs/api-design.md) and [route list](docs/api-routes.md)
- [Security](docs/security.md)
- [UI and UX guidelines](docs/ui-ux-guidelines.md)
- [Implementation roadmap](docs/implementation-roadmap.md)
- [Requirements traceability](docs/requirements-traceability.md)
- [Decisions and assumptions](docs/decisions-and-assumptions.md)
