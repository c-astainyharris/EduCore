# Change a school's plan or features

Features are turned on and off for each school by the EduCore team only (spec 7; D49). Schools
never see or change billing.

1. Get the signed plan change from the school (or the owner's written decision).
2. Sign in as the platform super admin and use *Platform* → *Schools* → the school:
   - Change plan: `PUT /platform/schools/:id/plan`.
   - One feature on or off: `PATCH /platform/schools/:id/features/:code`, with a reason.
   Every change is written to `platform_audit_logs`; a change made outside 07:00–20:00 Liberia
   time should be explained in the operations log (spec 18.4).
3. Turning a paid feature off starts its grace period: the school can still read for the days the
   plan allows, and the nightly `features.grace` job ends the grace period. Turning a feature off
   never deletes data, and exports always stay available (D29).
4. Check with the school's principal that the change shows as expected.

To offer a new plan: *Plans* → *Add plan*, with a code, a name and its features. A feature that
needs another (report cards need grades, for example) must include it. Plans live in the
database, so a new plan can be given to a school straight away (D71).
