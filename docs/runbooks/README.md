# Runbooks

Step-by-step instructions for running EduCore in production (spec 21.5; D68). Each one says what
to do, in order, and how to check it worked. Where a screen or command is not built yet, the runbook
says so and gives the safe way to do it meanwhile.

| Runbook | Use it when |
|---|---|
| [Deploy and roll back](deploy-and-rollback.md) | Releasing a new version, or undoing one |
| [Backups and restore](backups.md) | Setting up backups, the monthly restore test, or restoring for real |
| [Monitoring and alerts](monitoring.md) | Setting up the uptime monitor, or an alert has fired |
| [Rotate secrets](rotate-secrets.md) | A key may have leaked, a person with access leaves, or yearly |
| [Suspend a school, revoke sessions](suspend-school-and-revoke-sessions.md) | Unpaid account, security incident, or a lost phone |
| [School addresses](school-addresses.md) | Setting up wildcard DNS and HTTPS, giving a school an address, changing or turning one off |
| [Change a school's plan or features](change-plan-or-features.md) | A school changes plan, or a feature must be turned on or off |
| [SMS provider failover](sms-failover.md) | SMS are not arriving, or a provider is down |
| [Incident response](incident-response.md) | Anything that may affect schools' data or service |

Times are Liberia time (UTC). School hours are 07:00–17:00, Monday to Friday: no deploys or
maintenance then (NFR-01).
