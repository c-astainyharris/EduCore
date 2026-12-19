# Suspend a school, revoke sessions

## Suspend a school

A suspended school's staff, parents and students can no longer use EduCore: everyone there is
signed out, sign-in is refused, and every request answers "school suspended". Nothing is deleted.

1. Get written approval from the EduCore owner (and the reason: unpaid, incident, the school asked).
2. Sign in to the EduCore team area, *Schools* → the school → *Suspend school*. Write the reason
   (at least 10 characters) and confirm. (`POST /platform/schools/:id/suspend`, PLAT-03.)
3. Check: the school shows *Suspended*; signing in with a test account of that school is refused.
4. To lift it: the same dialog → *Reactivate school*, with a reason.
Both are written to `platform_audit_logs` and to the school's own activity log.

## Support access to a school

The EduCore team never has standing access to school data (D30). To look at a school to help it:

1. *Schools* → the school → *Ask for support access*: say why, and for how many hours (1 to 72).
2. The school's owner sees it under *Support access* and allows it (or says no). They can end it at
   any time. Tell the owner by phone that a request is waiting.
3. *Support access* → *Open school*. Every school page then shows a banner: you can only look;
   anything that would change data is refused. Every page you open is written to the school's
   activity log with the grant's ID (PLAT-05).
4. *Leave school* when done. Access ends by itself when the hours run out.

## Sign out one person everywhere

- **Staff member**: in the school, *Staff* → the person → *Turn off access* (`POST /staff/:id/disable`)
  signs them out at once. Turn access back on when it is safe.
- **Parent or student** (for example a lost phone): until a screen exists, as the owner role:
  ```sql
  UPDATE sessions SET revoked_at = now()
    WHERE user_id = (SELECT id FROM users WHERE phone = '+231770000000') AND revoked_at IS NULL;
  ```
  They can sign in again with their password; reset it if the phone was stolen.

## Sign out everyone

Change `SESSION_PEPPER` and restart (rotate-secrets.md). Use this only in a security incident.
