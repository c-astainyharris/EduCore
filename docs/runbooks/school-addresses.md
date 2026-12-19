# School addresses (D72)

Each school signs in at its own address, for example `sha.educore.lr`. The full design is in
`docs/domain-management.md`. This runbook covers the server set-up and the everyday tasks.

## First set-up (once per server)

1. **DNS.** Add two records at the DNS provider, both pointing to the server:
   - the platform address, for example `app.educore.lr` (`A`, and `AAAA` if used);
   - a wildcard, `*.educore.lr` (`A`, and `AAAA` if used).
2. **Settings.** In `deploy/.env.production` set:
   - `SCHOOL_BASE_DOMAIN=educore.lr`
   - `PLATFORM_HOSTS=app.educore.lr`
   For Caddy also set `EDUCORE_DOMAIN=app.educore.lr` and `SCHOOL_BASE_DOMAIN=educore.lr`.
3. **Deploy** as usual (deploy-and-rollback.md). Caddy reads `deploy/Caddyfile`.
4. **Check** (record the results in D72, `docs/decisions-and-assumptions.md`):
   - `https://app.educore.lr/sign-in` shows the EduCore sign-in page with a valid certificate.
   - `https://sha.educore.lr/sign-in` (use a real school's address) shows that school's page.
     The first visit takes a few seconds while Caddy gets the certificate.
   - `https://no-such-school.educore.lr` gets **no certificate** (the browser shows a TLS error).
     That is correct: Caddy asked the API, and the API said no.
   - On the server: `curl -s -o /dev/null -w '%{http_code}' http://api:4000/internal/tls/allowed?domain=sha.educore.lr`
     from inside the Docker network answers `200`; from the internet, `/internal/...` is not served.
5. Run `pnpm ops:domains-report` from a trusted machine with `DATABASE_URL` set. It must say every
   school has a working address. If not, give each school listed an address (below).

**Limits.** Let's Encrypt gives 50 new certificates per registered domain per week. If more than
about 40 schools will open their address for the first time in one week, switch to one wildcard
certificate instead. That needs a Caddy build with the DNS provider's plugin and an API token for
the DNS provider (DNS challenge). Ask before doing this; it changes the image.

## Give a school an address, or change it

EduCore team, on the platform address: **Schools** → the school → **Change address**.

- 3 to 63 small letters, numbers or dashes. Some words are reserved (`www`, `admin`, `api`, …).
- A reason of 10 or more characters is required. It goes in both activity logs.
- The old address stops working at once and stays reserved. Tell the school before you change it:
  everyone must sign in at the new address, and bookmarks to the old one stop working.

## Turn an address off or on

**Schools** → the school → **Turn address off** (reason required). Nobody can sign in at that
address; the school is **not** suspended. To stop a school entirely, suspend it instead
(suspend-school-and-revoke-sessions.md). **Turn address on** brings it back. A retired address
cannot be turned on.

## Something is wrong

| What you see | Likely cause | What to do |
| --- | --- | --- |
| "School not found" on a school's address | Address retired, off, or mistyped | Check the school's row on the Schools page |
| "This school's EduCore account is on hold" | The school is suspended | See suspend-school-and-revoke-sessions.md |
| Certificate error on a real school's address | DNS wildcard missing, or Let's Encrypt limit reached | Check DNS; check Caddy's log for `rateLimited` |
| Staff say they are signed out when moving between schools | Expected: each address has its own sign-in | Sign in once on each school's address |
| A person cannot sign in on a school's address but can on the platform address | They are not a member of that school | Check the school's staff or parent list |

## Custom domains

A school's own domain (for example `portal.samplehope.edu.lr`) is **not available yet**. The
database refuses to switch one on. See `docs/domain-management.md` section 11.
