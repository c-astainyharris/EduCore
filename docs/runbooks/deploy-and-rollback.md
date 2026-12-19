# Deploy and roll back

EduCore ships as two images built by CI from a version tag: `educore-app` (API, worker,
migrations, backups) and `educore-web` (Caddy with the web app and `deploy/Caddyfile`).
The database is the provider's managed PostgreSQL 16 (D26).

## First set-up of a server

1. Create the managed PostgreSQL 16 database with point-in-time recovery on (14 days), and a
   second, separate bucket for backups (another provider or region).
2. Run `pnpm db:setup` once from a trusted machine with `DATABASE_ADMIN_URL` pointing at the
   managed database, and `BACKUP_DATABASE_URL` set, so the backup role is made too.
3. Copy `.env.example` to `deploy/.env.production` on the server and fill in every value:
   - `NODE_ENV=production`, `COOKIE_SECURE=true`, `APP_URL` and `ALLOWED_ORIGINS` = `https://<domain>`.
   - New random `SESSION_PEPPER` and `MFA_ENCRYPTION_KEY` (see the file for how to make them).
   - `STORAGE_DRIVER=s3` and the bucket settings (D67); `SMS_PROVIDER=orange` and its keys (D66).
   - `PUBLIC_API_URL`, `SMS_WEBHOOK_TOKEN`, `MONITOR_TOKEN` (each `openssl rand -hex 24`).
   - `SCHOOL_BASE_DOMAIN` (for example `educore.lr`) and `PLATFORM_HOSTS` (the platform address,
     for example `app.educore.lr`; the same as `EDUCORE_DOMAIN`). See school-addresses.md (D72).
   - `BACKUP_DATABASE_URL`, `BACKUP_PUBLIC_KEY_FILE` and `BACKUP_STORAGE_*` (see backups.md).
   The API and worker refuse to start if anything required is missing or unsafe for production.
4. Point the domain's DNS at the server, and add the wildcard record `*.<SCHOOL_BASE_DOMAIN>` to
   the same server (school addresses, D72). Set `SCHOOL_BASE_DOMAIN` for Caddy too. Set `EDUCORE_DOMAIN` and `ACME_EMAIL` in the shell or a
   `deploy/.env` file for Compose. Caddy gets the certificate on first start.
5. Set up the uptime monitor (monitoring.md) and the nightly backup (backups.md) before go-live.
6. Add each school from the EduCore team area: *Schools* → *Add school*, then *First owner*; give
   the owner the set-up code (it is also sent by SMS).

## Release (outside school hours)

1. Tag the release on `main` (`v1.4.0`). CI runs every check and the browser tests with the
   production security headers, then builds and pushes both images tagged with the commit.
2. On the server, with `IMAGE_TAG=<commit>`:
   ```
   docker compose -f deploy/compose.prod.yml pull
   docker compose -f deploy/compose.prod.yml run --rm migrate
   docker compose -f deploy/compose.prod.yml up -d api worker web
   ```
   Migrations only add (expand first, remove in a later release), so the previous image still
   works with the new database (spec 21.3).
3. Check, within 10 minutes:
   - `curl -fsS https://<domain>/api/v1/readyz` answers `{"ok":true}`.
   - The ops check is green: `curl -H "Authorization: Bearer $MONITOR_TOKEN" https://<domain>/api/v1/ops/status`.
   - Sign in with the synthetic smoke-test account and open the dashboard.
   - `docker compose -f deploy/compose.prod.yml logs --since 10m api worker` shows no errors.
4. Write the release, the time and the result in the release log.

## Roll back

If any check fails, put the previous image back. The database is not rolled back:
```
IMAGE_TAG=<previous commit> docker compose -f deploy/compose.prod.yml up -d api worker web
```
Then check as above. If a migration itself is wrong, do not edit or delete it: write a new
migration that fixes it, test it, and release it. Never run `db:reset` or the seed in production
(the seed refuses to run there).
