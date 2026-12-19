# Backups and restore

Two layers (spec 21.4; D68):

1. **Point-in-time recovery (first choice).** The managed database keeps 14 days of continuous
   history. Use the provider's console to restore to any minute. Recovery point: minutes (NFR-08).
2. **Nightly encrypted dump at a second provider.** For when the provider or its account is lost.
   Kept 30 days daily and 12 months monthly (`pnpm ops:backup` deletes older ones).

The dump is encrypted on the server with a **public** key. Only the **private** key can open it,
and the private key is never on the server.

## Set up once

1. On a trusted computer: `pnpm ops:backup-keys ./backup-keys`.
2. Put `educore-backup-public.pem` on the server; set `BACKUP_PUBLIC_KEY_FILE` to its path.
3. Keep `educore-backup-private.pem` in two safe places off the server (for example the owner's
   password manager and a sealed USB stick in the office safe). Delete it from the computer.
   **Without it no backup can be restored.**
4. Set `BACKUP_DATABASE_URL` (the `educore_backup` role made by `pnpm db:setup`: read-only, sees
   every school) and the `BACKUP_STORAGE_*` settings for the second bucket. Turn on versioning
   and an object lock or "no delete" rule for 30 days on that bucket if the provider offers it.
5. Schedule the backup every night at 02:00 (host cron or the platform's scheduler):
   ```
   0 2 * * * cd /opt/educore && IMAGE_TAG=<commit> docker compose -f deploy/compose.prod.yml run --rm backup
   ```
6. Check the next morning: the ops check shows `backup: last good run … h ago`.

## Monthly restore test (T11)

On a machine that has the private key and a PostgreSQL 16 server it may use (not production):
```
RESTORE_ADMIN_URL=postgresql://postgres:…@localhost:5432/postgres \
BACKUP_PRIVATE_KEY_FILE=/secure/educore-backup-private.pem \
BACKUP_STORAGE_BUCKET=… BACKUP_STORAGE_ACCESS_KEY=… BACKUP_STORAGE_SECRET_KEY=… \
DATABASE_URL=<production app URL, only to record the result> \
pnpm ops:restore-drill
```
It restores the newest backup into a new database, compares every table's row count and the money
totals with what the backup recorded, prints the time taken, records the result for monitoring,
and drops the test database. `"ok": true` means T11 passed. Write the result and the minutes in
the restore log. If it fails, treat it as an incident: the backups may not be usable.

## Restore for real

1. Decide with the owner: point-in-time recovery (minutes of loss) or the nightly dump (up to a day
   of loss). Prefer point-in-time recovery whenever the provider is available.
2. Put the app in maintenance: `docker compose -f deploy/compose.prod.yml stop api worker`.
3. Point-in-time: restore in the provider's console to a new database, then change
   `DATABASE_URL` and `MIGRATION_DATABASE_URL` to it.
   Nightly dump: create an empty PostgreSQL 16 database, run `pnpm db:setup` against it (roles),
   then run the restore test with `--keep --backup <name>` and point the settings at the kept
   database. Run `pnpm db:migrate` to check it is at the current version.
4. Start the app, run the release checks (deploy-and-rollback.md), and check a few schools' latest
   rolls and payments with their staff.
5. Tell the schools what time the data was restored to. Record it as an incident.
Target: service back within 8 hours (NFR-09).
