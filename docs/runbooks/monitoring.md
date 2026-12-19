# Monitoring and alerts

Spec 18.4; D68. Alerts go to the on-call developer by email and SMS.

## Set up

1. **Uptime monitor** (any service that checks from two regions and sends email and SMS, for
   example Better Stack or UptimeRobot):
   - Check A: `GET https://<domain>/api/v1/readyz` every minute. Alert after 2 failures.
   - Check B: `GET https://<domain>/api/v1/ops/status` with header
     `Authorization: Bearer <MONITOR_TOKEN>` every 5 minutes. Alert on any answer that is not 200.
2. **Error tracking**: create a project in Sentry (or similar) with personal-data scrubbing on.
   Put its DSN in `ERROR_TRACKING_DSN` for the API and worker and restart. Unexpected API errors
   (with the request id) and failed worker jobs (with the job name) are reported, scrubbed of personal
   details (D70). Alert on any new error type, and on more than 1% of requests failing for 5 minutes.
3. **Logs**: the API, worker and Caddy write JSON to standard output. Send them to the host's log
   service with 30-day retention. Every request line has `responseTime`: set an alert for p95 over
   1 second for 10 minutes on `/api/v1/*`.
4. **Database**: in the provider's console, alert on storage over 80% and connections over 80%.

## What the ops check looks at

| Check | Problem when | First thing to do |
|---|---|---|
| `database` | not reachable | Provider status page; restart api if the database is fine |
| `worker` | no heartbeat for 3 minutes | `docker compose … logs worker`; `docker compose … up -d worker` |
| `sms_queue` | an SMS could have gone 15+ minutes ago | sms-failover.md |
| `failed_jobs` | any job used up its tries in 24 h | Worker logs for that job name; fix, then the record shows "Failed" in the app |
| `backup` | last good nightly backup older than 26 h, or it failed | Run the backup by hand; read its error (backups.md) |
| `restore_drill` | none in 35 days, or it failed | Run the monthly restore test (backups.md) |
| `job_queue` | pg-boss tables missing | Start the worker once; it creates them |

The answer has counts and ages only: no school, person or message text.
