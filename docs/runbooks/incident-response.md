# Incident response

Spec 18.5. An incident is anything that may expose, change or lose a school's data, or stop schools
taking rolls, recording payments or printing results.

1. **Detect and name a lead.** One person leads and keeps a timeline (time, what was seen, what
   was done) from the first minute.
2. **Contain**, as needed:
   - Revoke sessions of a person or a school, or suspend a school (suspend-school-and-revoke-sessions.md).
   - Rotate any secret that may be known (rotate-secrets.md).
   - Turn off the affected feature for the affected schools (change-plan-or-features.md).
3. **Assess** from the audit logs (`audit_logs` per school, `platform_audit_logs`,
   `portal_download_logs`, `data_export_logs`): which schools, which people, which records, since when.
4. **Notify** the affected school within 24 hours of confirming that its data was affected, in plain
   English: what happened, what data, what we did, what they should do. Notify authorities as legal
   counsel advises.
5. **Fix** the cause, test the fix, release it (deploy-and-rollback.md). Restore data if needed
   (backups.md).
6. **Review** within 5 working days: a written post-incident review with the timeline, cause, what
   went well, and actions with owners and dates. No blame.
