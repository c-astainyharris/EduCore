# SMS provider failover

EduCore sends through `SMS_PROVIDER` (Orange Liberia) and, if set, falls back to
`SMS_FALLBACK_PROVIDER` (Twilio) for any message the first cannot take (D66).

## SMS are not arriving

1. Look at *Messages* in a school: click a message to see each step.
   - **Waiting to send** for long: the worker may be stopped (ops check `worker`) or it is
     20:00–07:00, when only sign-in codes go out.
   - **Sent** but never **Delivered**: the provider took it; check the provider's dashboard and the
     delivery-report settings (Orange: the address with `SMS_WEBHOOK_TOKEN`).
   - **Failed**: the history shows the provider's reason. A wrong number fails at once.
2. Check the provider's status page and our credit balance with them.

## Switch providers

- If a fallback is set, nothing is needed: each message tries the second provider at once.
- To make the other provider the main one: swap `SMS_PROVIDER` and `SMS_FALLBACK_PROVIDER` in the
  settings and restart the worker. Messages already waiting are sent by the new main provider.
- Tell the schools if absence messages were late, and roughly how late.

## Back to normal

Swap the settings back once the main provider has delivered test messages to an Orange and a
Lonestar MTN phone. Record the outage in the operations log.
