# Rotate secrets

Do this when a secret may have leaked, when a person who knew it leaves, and once a year.
Change one secret at a time, outside school hours, and check after each.

| Secret | Effect of changing it | How |
|---|---|---|
| `SESSION_PEPPER` | Everyone is signed out | New value (`openssl rand -hex 32`), restart api and worker |
| `MFA_ENCRYPTION_KEY` | None if done in order | Put the old key in `MFA_ENCRYPTION_KEY_PREVIOUS` and a new one (`openssl rand -hex 32`) in `MFA_ENCRYPTION_KEY`; restart api. Run `pnpm ops:rotate-mfa-key` (with `--dry-run` first) where `MIGRATION_DATABASE_URL` and both keys are set. When it reports `cannotOpen: 0` and a second run re-encrypts 0, remove `MFA_ENCRYPTION_KEY_PREVIOUS` and restart |
| Database passwords | None if done in order | `ALTER ROLE … PASSWORD …` as admin, update `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `BACKUP_DATABASE_URL`, restart |
| `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | None if done in order | Make a new key at the provider, update settings, restart, then delete the old key |
| `SMS_WEBHOOK_TOKEN` | Orange reports stop until Orange has the new address | New value, restart api, give Orange the new delivery-report address |
| Orange / Twilio keys | None if done in order | New keys at the provider, update settings, restart worker (and api for Twilio's token), delete old keys |
| `MONITOR_TOKEN` | Check B alerts until updated | New value, restart api, update the monitor |
| Backup key pair | Old backups still need the **old** private key | Make a new pair, put the new public key on the server; keep the old private key until its last backup is deleted (12 months) |

After each change: run the release checks in deploy-and-rollback.md. Record what was changed and
when (not the values) in the operations log.
