# School web addresses and sign-in branding (D72)

This is the reference for how EduCore finds a school from the web address, how sign-in is tied
to that school, how each school brands its sign-in page, and how custom domains will be added
later. It is the source of truth: the code must match it.

Every section marks what it describes:

- **[Existing]** built before D72 and unchanged.
- **[Release 1]** new in D72, built and tested.
- **[Later]** planned for the custom-domain release; not built, and switched off.

## 1. The decision in one paragraph

EduCore stays one shared application, one shared API and one PostgreSQL database for every
school **[Existing]**. Each school gets its own address under the EduCore platform domain, for
example `sha.educore.lr` **[Release 1]**. Later, a school may connect a domain it owns, for
example `portal.samplehope.edu.lr` **[Later]**. Both kinds go through the same table and the
same lookup. The address only says _which school's sign-in page_ to show. It never grants
access: the person still needs an active membership in that school, and every school table
stays behind forced row-level security **[Existing]**.

## 2. Kinds of host

| Host                                                                | What it serves                                                                                                                                                         | Status        |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| Platform host (`PLATFORM_HOSTS`, e.g. `app.educore.lr`)             | EduCore team pages; sign-in for anyone, with the school chooser for people in several schools; support access (D71)                                                    | [Existing]    |
| School subdomain (`<label>.<SCHOOL_BASE_DOMAIN>`, e.g. `sha.educore.lr`) | One school's branded sign-in page and its school pages. Sign-in is only for members of that school.                                                                   | [Release 1]   |
| Custom domain (e.g. `portal.samplehope.edu.lr`)                     | The same as a school subdomain, once verified and switched on                                                                                                          | [Later]       |
| Anything else                                                       | Nothing. The page says the address is not an EduCore school; every API route except `GET /site` answers `SITE_NOT_FOUND` (404).                                          | [Release 1]   |

In development, `SCHOOL_BASE_DOMAIN=localhost` and `PLATFORM_HOSTS=localhost,127.0.0.1`. Modern
browsers send `*.localhost` to this computer, so `http://sha.localhost:5173` is Sample Hope
Academy and `http://localhost:5173` is the platform host.

## 3. Finding the host (normalisation) [Release 1]

`apps/api/src/http/site.ts` reads **only the `Host` header**. `X-Forwarded-Host`,
`Forwarded` and any other forwarded-host header are ignored, whatever they say. Caddy passes the
browser's `Host` through unchanged and refuses requests whose `Host` does not match the TLS name
(`strict_sni_host on`). The development and preview servers proxy `/api` without changing
`Host`.

The host is normalised before any lookup:

1. Missing, longer than 255 characters, or containing a space, comma, `@`, `/`, `\`, `[` or
   `]` → invalid.
2. The port is removed (it must be 1–65535 digits if present), then the value is lower-cased and
   one trailing dot is removed.
3. Each label must be 1–63 characters of `a-z`, `0-9` and `-`, not starting or ending with `-`;
   the whole name at most 253 characters. Non-ASCII names must arrive as punycode (`xn--`);
   browsers already do this.
4. IP addresses are accepted only when listed in `PLATFORM_HOSTS` (development).

An invalid host is treated as an unknown host. Normalisation and lookup are pure functions with
their own tests.

## 4. Resolving the host to a site [Release 1]

```
normalised host
  ├─ in PLATFORM_HOSTS                         → platform
  ├─ <label>.<SCHOOL_BASE_DOMAIN>, one label
  │    └─ school_domains: kind=subdomain, label, status=active
  │         ├─ school active                   → school (school_id)
  │         └─ school suspended                → suspended
  ├─ school_domains: kind=custom, hostname, status=active  → school   [Later; never matches in Release 1]
  └─ otherwise                                 → unknown
```

- Retired and turned-off addresses do not resolve (unknown).
- Resolution is read from `school_domains`, which has no tenant data and no row-level security
  (it is looked up before any school is known), and from `schools.status`. Results are cached in
  the API process for 30 seconds; changes made through the platform routes clear the cache at
  once.
- **Resolution is not authorization.** It picks the sign-in page and the school a new session
  may be made for. Every school request still goes through the session, membership, school
  status, feature and permission steps of the pipeline, and forced RLS.

## 5. Sign-in on each kind of host

### 5.1 Platform host [Existing, unchanged]

Sign-in works as before: one school is chosen at once, several schools go to the chooser, the
EduCore team goes to the platform pages. Support access (D71) starts only from here.

### 5.2 School host [Release 1]

- `POST /auth/login` checks the password exactly as before (lockouts, rate limits, the same
  message for a wrong person or password). Then the person must have an **active membership in
  this school**, and the school must be active. If not, the answer is the same
  `UNAUTHENTICATED` as a wrong password, so the page does not reveal who belongs to the school.
  A suspended school answers `SCHOOL_SUSPENDED`.
- The new session is made for this school only: `active_school_id` and the new
  `site_school_id` are both this school. There is never a school chooser here, even for people
  in several schools.
- EduCore team accounts cannot sign in on a school host (they hold no memberships, PLAT-06).
- MFA, the CSRF token, session rotation and the audit entry `auth.sign_in` are unchanged.
- `POST /auth/activate` (set-up and reset codes) accepts only a code issued by this school.
- `POST /auth/reset/sms-request` sends a code only for a parent membership in this school. The
  answer is still always `{ ok: true }`.

### 5.3 Every signed-in request [Release 1]

Before the membership step the pipeline compares the session with the host:

- The session's `site_school_id` must equal the school of the host (or be empty on the platform
  host). Otherwise the request is treated as having no session (`UNAUTHENTICATED`). The session
  is not ended: the right address keeps working.
- On a school host the active school can never change: `POST /auth/active-school` for another
  school answers `NOT_FOUND`. To work in another school the person opens that school's address
  (the user menu links to it) or the platform host.
- EduCore team routes (`/platform/*`) answer `NOT_FOUND` on any school host.
- On an unknown host every route answers `SITE_NOT_FOUND`.

### 5.4 Cookies [Existing, kept]

The session cookie stays host-only: `__Host-sid` in production (`Secure`, `Path=/`, no
`Domain`), `sid` in development (no `Domain`). A cookie made on `sha.educore.lr` is never sent to
`rms.educore.lr` or to the platform host. There is no shared cookie across subdomains. Each
address has its own sign-in.

## 6. Sign-in branding [Release 1]

Each school chooses how its sign-in page looks. Only approved choices exist, so no school can add
its own HTML, CSS or script.

| Setting           | Choices                                                                                               | Stored in                               |
| ----------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Layout (template) | `classic` (card with logo above), `split` (school colour panel beside the form), `banner` (colour band across the top) | `school_branding.template`              |
| Colour            | 8 approved colours, each with white text at contrast 4.5:1 or more: green, blue, navy, maroon, purple, teal, brown, charcoal | `school_branding.color`                 |
| Welcome title     | up to 60 characters, plain text                                                                       | `school_branding.welcome_title`         |
| Welcome message   | up to 300 characters, plain text                                                                      | `school_branding.welcome_message`       |
| Show motto        | yes / no                                                                                              | `school_branding.show_motto`            |
| School name       | reused                                                                                                | `schools.name` [Existing]               |
| Motto             | reused                                                                                                | `schools.motto` [Existing]              |
| Logo              | PNG or JPEG, up to 300 KB and 1024 × 1024 pixels, type read from the file's bytes                    | `schools.logo_file_id` [Existing column, first used now] |

- A school with no branding row shows `classic` in green with no welcome text.
- Routes: `GET /school/branding`, `PUT /school/branding`, `POST /school/branding/logo`,
  `POST /school/branding/logo/remove`. Screen: *Sign-in page* under Set-up (`/setup/branding`).
- Who may change it: `school.settings.manage` (owner and principal by default). Every change is
  audited (`branding.update`, `branding.logo_set`, `branding.logo_removed`) with a reason.
- The settings page shows a live preview using the same component as the real sign-in page.
- Text is shown as text (React escapes it); nothing the school types is used as markup or a
  style.
- `school_branding` is a school table with forced RLS. The public `GET /site` reads it inside a
  transaction whose `app.school_id` is the resolved school, so RLS still decides what is read.

### 6.1 The logo is the only public file

Files stay in the private bucket (D67). The sign-in page cannot use a signed link, because the
visitor is not signed in. So `GET /api/v1/site/logo` streams **only the file named in
`schools.logo_file_id` of the school resolved from the host**, and only when it is a PNG or JPEG.
No file id is accepted from the request, so no other file can be reached this way. The answer
carries `Content-Type` from the stored type, `X-Content-Type-Options: nosniff`, the API's
`default-src 'none'` CSP and a 5-minute cache. The settings page tells the owner the logo is
shown to anyone who opens the address.

## 7. Platform controls [Release 1]

EduCore team only (super-admin with MFA), on the platform host:

| Action                       | Route                                          | Rules                                                                                                                                       |
| ---------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| List addresses               | `GET /platform/domains` (optional `schoolId`) | Every address with its school, kind, status and whether it is the main one                                                                  |
| New school                   | `POST /platform/schools`                       | Optional `subdomain`; default is the school code in lower case. Refused if reserved or taken (`ADDRESS_TAKEN`).                             |
| Change a school's address    | `POST /platform/schools/:id/subdomain`         | Label rules below, reason 10–300. The old address is retired: it stops working and stays reserved, so nobody else can take it.             |
| Turn an address off / on     | `POST /platform/domains/:id/disable`, `/enable` | Reason 10–300. Off stops sign-in on that address; the school is not suspended. A retired address cannot be turned on.                       |
| Add a custom domain          | `POST /platform/schools/:id/custom-domains`    | **[Later]** Registered as planned: answers 501.                                                                                             |

Every change is written to the platform audit log and to the school's audit log
(`domain.subdomain_changed`, `domain.disabled`, `domain.enabled`). The school owner sees the
school's addresses, read-only, on the branding settings page.

### 7.1 Label rules

- 3–63 characters: `a-z`, `0-9` and `-`; not starting or ending with `-`; no `--` in positions 3–4
  (keeps `xn--` free).
- Not reserved: `www`, `app`, `api`, `admin`, `platform`, `status`, `staging`, `dev`, `test`,
  `demo`, `mail`, `smtp`, `imap`, `pop`, `ftp`, `ns1`, `ns2`, `cdn`, `static`, `assets`,
  `files`, `help`, `support`, `docs`, `blog`, `login`, `signin`, `auth`, `portal`, `billing`,
  `educore`, `root`, `internal`, `m`, `monitor`. The list is in `packages/shared/src/domains.ts`
  and repeated in the migration's back-fill function.
- Unique across every school and every status (retired labels stay reserved).

## 8. Database [Release 1]

Migration `prisma/migrations/20261222000001_school_domains` (new; no earlier migration edited):

- `school_domains` (platform table, no RLS, like `support_grants`): `id`, `school_id` → `schools`,
  `kind` (`subdomain` | `custom`), `label` (subdomains), `hostname` (custom domains), `status`
  (`active` | `disabled` | `retired` | `pending`), `is_primary`, `verification_token_hash`,
  `verified_at`, `disabled_reason`, timestamps and `created_by`.
  - A check keeps the shape right: a subdomain has a label and no hostname; a custom domain has a
    hostname and no label. Labels and hostnames must already be lower case.
  - Unique label (all statuses); unique custom hostname; at most one active main address per
    school.
  - **Release 1 lock:** a check forbids `kind = 'custom' AND status = 'active'`. A custom domain
    can be recorded but never switched on until a later migration lifts this.
  - The app role may select, insert and update; nobody deletes.
- `school_branding` (school table, forced RLS, `tenant_isolation` policy): `school_id` primary key
  → `schools`, `template`, `color`, `welcome_title`, `welcome_message`, `show_motto`,
  timestamps, `created_by`, `updated_by`. Checks on lengths and the approved values.
- `sessions.site_school_id` (nullable, → `schools`): the school whose address made the session;
  empty for the platform host. Existing sessions are left empty, so they keep working on the
  platform host and are refused on a school host until the person signs in there.

### 8.1 Back-fill and collisions

The migration creates `backfill_school_subdomains()` and runs it once. For each school with no
active main subdomain it tries the lower-case school code:

- valid, not reserved, not taken → creates the active main subdomain;
- otherwise → creates nothing and reports the school with the reason (`invalid`, `reserved` or
  `taken`).

It never changes or deletes a school, user, membership, session or other record. Running it again
does nothing for schools that already have an address.

`pnpm ops:domains-report` lists every school with no working address, with the reason and a
suggested label. It exits with code 1 when any school needs attention. The EduCore team then gives
those schools an address from the platform screen.

## 9. Configuration

| Variable             | Default                 | Meaning                                                                                                           | Status      |
| -------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------- |
| `SCHOOL_BASE_DOMAIN` | `localhost`             | The domain school subdomains live under. Must not be `localhost` in production.                                  | [Release 1] |
| `PLATFORM_HOSTS`     | `localhost,127.0.0.1`   | Comma-separated hosts for the platform pages. In production, the platform address (for example `app.educore.lr`). | [Release 1] |
| `EDUCORE_DOMAIN`     | —                       | Caddy: the platform address. Keep equal to the first `PLATFORM_HOSTS` entry.                                     | [Existing]  |

The web app has no new settings: it asks the API (`GET /site`) on the same address. Custom
domains are switched off in code (`CUSTOM_DOMAINS_RELEASED = false`) and in the database
(section 8). No environment variable can switch them on.

## 10. Deployment, DNS and HTTPS

What is needed on the server **[Release 1]**:

1. DNS: an `A` (and `AAAA` if used) record for the platform address, and a **wildcard** record
   `*.educore.lr` pointing to the same server.
2. Caddy (`deploy/Caddyfile`) serves the platform address and `*.<SCHOOL_BASE_DOMAIN>` in one
   site block. Certificates for school addresses are obtained **on demand**, one per address, the
   first time it is opened. Before asking Let's Encrypt, Caddy calls
   `GET http://api:4000/internal/tls/allowed?domain=<host>`; the API says yes only for platform
   hosts and active school addresses. That route is outside `/api`, so it cannot be reached from
   the internet through Caddy.
3. `strict_sni_host on` makes Caddy refuse a request whose `Host` differs from the TLS name.
4. `/api/*` is passed to the API on the same address (same origin), with the `Host` unchanged.
5. Set `SCHOOL_BASE_DOMAIN` and `PLATFORM_HOSTS` for the API.

Let's Encrypt allows 50 new certificates per registered domain per week. That is enough for
Release 1. A wildcard certificate (DNS challenge, needs a Caddy build with the DNS provider's
plugin) is the alternative if many schools start in one week.

**Not tested here.** The build environment cannot run Caddy, Docker or real DNS. Wildcard DNS,
on-demand HTTPS and the Caddyfile changes must be tried on the staging server and recorded in
D72 before go-live. Tested here: everything in the API and web app, using `*.localhost` hosts.

## 11. Custom domains [Later]

Designed now so nothing has to change in the lookup:

1. The school (or the EduCore team) adds a hostname. It is stored as `kind=custom`,
   `status=pending`, with a random token whose hash is kept.
2. The school adds a DNS `TXT` record `_educore.<hostname>` with the token and a `CNAME` to its
   EduCore subdomain.
3. EduCore checks the records, sets `verified_at`, and the team switches it on (`active`). The
   on-demand TLS check already accepts active custom hostnames.
4. The school's subdomain keeps working.

Before this ships: a migration lifts the Release 1 lock, `CUSTOM_DOMAINS_RELEASED` becomes true,
the planned routes are built, and the plan feature that allows it is decided. Until then the
planned route answers 501 and the database refuses an active custom domain.

## 12. Security summary

| Rule                                                  | How                                                                     |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| Never trust forwarded-host headers                    | Only `Host` is read; Caddy keeps it and checks it against TLS           |
| Hostname is not authorization                         | Membership, status, features, permissions and RLS still decide          |
| No access without membership                          | Sign-in on a school host needs an active membership there               |
| RLS stays authoritative                               | Branding is a forced-RLS table; public reads set the school context     |
| No private files made public                          | Only the designated logo, streamed by the API from the resolved school  |
| No cookies across subdomains                          | Host-only `__Host-sid`, no `Domain`                                     |
| Same-origin API                                       | `/api` on every address goes to the API through Caddy                   |
| Unknown and malformed hosts                           | `SITE_NOT_FOUND`; no school data                                        |
| Custom domains stay off                               | Database check, code constant, planned route                            |
