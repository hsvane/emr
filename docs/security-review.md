# Security review (§14)

Tracks the Stage 9 security review checklist (`plan/09-observability-hardening.md`): each item's
finding and disposition, per acceptance criterion 3 ("every finding raised during the review is
either fixed or recorded here with a rationale"). Updated incrementally as each item completes.

## 1. Headers / CSP / HSTS per topology

**Finding:** `@fastify/helmet` was already wired with the spec's directives (`security.ts`), but
there was no automated assertion pinning `Content-Security-Policy`, `Strict-Transport-Security`,
`X-Content-Type-Options` and `X-Frame-Options` on every response.

**Disposition:** no code gap. Added assertions to `server.test.ts` (`sends the §14.1 security
headers on every response`). Helmet merges our partial `directives` onto its own defaults rather
than replacing them, so the assertions use `.toContain()` rather than an exact-string match — an
earlier draft of this test asserted the full string and failed against correct code.

Not yet independently verified against a real deployed instance under Docker/Caddy per topology
(see "pending manual verification" note in `docs/runbooks/logs-and-grafana.md` for the equivalent
caveat on the observability stack) — this environment has no Docker. The in-process Fastify
`app.inject` tests are the convention this test suite already uses everywhere else, and they do
exercise the real plugin registration and header-setting code path, just not a live TLS-terminated
deployment.

## 2. CSRF test matrix

**Finding:** the only CSRF defense in place was the `X-Requested-With: mjolnir` header check. A
cross-site `<form>` POST does not carry custom headers (only simple headers survive a no-CORS form
submission), so a form-based CSRF was not actually blocked by that check alone — spec §14.2 already
called for an `Origin`/`Sec-Fetch-Site` check on top of it, but it wasn't implemented.

**Disposition:** fixed. `security.ts`'s `onRequest` hook now also rejects any state-changing
request where `Sec-Fetch-Site: cross-site`, or where an `Origin` header is present and doesn't
match the CORS allow-list (`originAllowed`, reusing `corsOrigins(config)` — the same allow-list
already used for CORS, including per-tenant subdomains in multi/subdomain topology). Covered by
`server.test.ts`'s `CSRF matrix` block: same-origin accepted, foreign `Origin` rejected, cross-site
`Sec-Fetch-Site` rejected regardless of `Origin`, same-origin `Sec-Fetch-Site` accepted, a combined
cross-site-form-post case, and a foreign-subdomain-under-subdomain-topology case.

## 3. Session tests

**Finding:** session regeneration-on-login and revoke-all were already covered by pre-existing
tests. Fixation (a pre-set attacker cookie must never become the authenticated session) and cookie
attributes per HTTPS/dev were not.

**Disposition:** no code gap — `auth/service.ts` always issues a fresh session id on login rather
than reusing whatever cookie arrived with the request, and cookie attributes (`Secure`, `HttpOnly`,
`SameSite=Lax`, `Path`) are already set from topology/APP_URL, not hardcoded. Added a fixation case
to `auth.test.ts` (an attacker-planted cookie is never reused as the issued session and grants no
access on its own) and a new `cookies.test.ts` asserting attribute values per HTTPS/dev.

## 4. Upload abuse tests

**Finding:** none of polyglot files, zip bombs, SVG-with-script or path-traversal filenames had
test coverage, though the files module (§11.5) already defends each case architecturally.

**Disposition:** no code gap, tests only — see `files.test.ts`'s `upload abuse` block.

- **Polyglot files** (e.g. a valid PNG with an HTML/script payload appended): `sharp` fully decodes
  and re-encodes raster images during `normalizeImage`, so trailing bytes never survive.
- **Zip bombs:** the service never decompresses archive contents — they're stored as opaque blobs
  — so the existing upload-size cap (applied to bytes received, not bytes an archive might inflate
  to) is sufficient. Verified a 10 MB-inflating archive uploads/stores at its compressed size, and
  that an oversized upload is rejected by its own byte count before any possible decompression.
- **SVG with a real `<script>` tag:** content isn't sanitized by design; `image/svg+xml` is always
  served `Content-Disposition: attachment` (even if the caller requests `inline`) with
  `Content-Security-Policy: default-src 'none'; sandbox` on `/files/:token`, which is the actual
  mitigation.
- **Path traversal filenames** (Unix `../../../etc/passwd` and Windows `..\..\windows\...`):
  `sanitizeName()` keeps only the basename before it's used to derive a storage key, and
  `assertKey()` in `packages/storage/src/types.ts` independently rejects `.`/`..` segments and
  disallowed characters as a second layer.

## 5. SSRF tests on every user-supplied URL path

**Finding:** three paths take a user-supplied URL. Link posts and media URLs (`posts/jobs.ts`,
`integrations/jobs.ts`) already go through `safeFetch` (`apps/api/src/lib/safe-fetch.ts`), the
single choke point for outbound HTTP — it resolves DNS first and rejects private/loopback/link-local
results, and is already covered by `safe-fetch.test.ts` (`refuses literal private addresses without
touching the network`, `refuses host names that resolve to private addresses`, redirect/size/timeout
cases). Storage endpoints are only configurable at the platform level (`platform.storage.s3_endpoint`, a
platform setting of the system tenant that needs step-up to change), operator-trusted like `DB_URL`, with no tenant-writable equivalent — nothing to
test there.

The fourth path, the tenant-writable `email.smtp.host` setting (§11.4, any admin with
`email.manage`), was a real gap: it drives a raw TCP connection opened by `nodemailer`, entirely
outside `safeFetch`'s HTTP-only reach, and had no validation at all — a tenant admin could point it
at `169.254.169.254`, `127.0.0.1`, or any internal host reachable from the API process.

**Disposition:** fixed. `settings/service.ts`'s `update()` now runs `checkSmtpHostNotPrivate()` for
`email.smtp.host`: a literal IP is checked with the existing `isPublicAddress()`; a hostname is
resolved (`dns/promises.lookup`, `{ all: true }`) and every returned address is checked the same
way; a private/loopback/link-local result is rejected as `validation_failed` / `blocked_host`
(new i18n key, `en`+`es`). An unresolvable hostname is accepted — it poses no SSRF risk, and the
test-email flow (§11.6) will surface real connectivity failures. Platform-level `platform.smtp.host` is
deliberately left unrestricted (operator-trusted, defaults to `127.0.0.1` for local dev). Covered by
`settings.test.ts`'s step-up test, extended with a loop over `127.0.0.1`, `169.254.169.254`,
`10.0.0.5`, `::1`, `localhost` (all rejected) and a public hostname (accepted). See spec §14.5.

## 6. Secret leakage scan of logs and API responses

**Finding:** `logging/redact.ts` masks secrets by matching property *names* against a pattern
(`SECRET_KEY`-style keys). That's blind to a secret embedded as a substring under an unrelated
field name — exactly what MFA enrollment does: the TOTP secret appears raw inside `totp.uri`
(`otpauth://totp/...?secret=<raw>`), a field name-based redaction would never flag. No test existed
that scanned response bodies or log lines for the actual secret *value* across a whole flow, for any
of the three real secret-bearing flows (API keys, MFA/TOTP + recovery codes, OAuth channel tokens).

**Disposition:** no code gap found — each flow already scopes its one-time reveal correctly:

- **API keys** (`api-keys/service.ts`): the raw key is returned only in the `201` response of
  `POST /v1/api-keys`; only `keyHash` (sha256) is persisted; the list view exposes just an 8-char
  `prefix`, a deliberate partial disclosure, not a leak.
- **MFA/TOTP** (`auth/mfa.ts`, `auth/service.ts`): the TOTP secret (embedded in `totp.uri`, and
  again as `manualKey`) is returned only once, from `POST /auth/mfa/methods`; the 10 recovery codes
  are returned only once, from the `POST /auth/mfa/verify` that completes enrollment. Neither
  appears again in any subsequent list/read/audit response.
- **OAuth channel tokens** (`integrations/`): persisted encrypted (`packages/crypto`, AAD-bound to
  table/column/row per §14.4); no route ever returns it, decrypted or otherwise.

Added `apps/api/test/secret-leakage.test.ts`: a `tracker()` wrapper records every response body
issued during each flow into a list, and `assertNeverLeaked()` asserts a canary secret value is
absent from every captured body except its one legitimate reveal (none, for the OAuth case), and
absent from every captured log line. This is value-level scanning, complementary to
`redact.ts`'s name-level masking — it's what would have caught the `uri`-embedded-secret shape of
gap if one existed, and it now guards against a future regression reintroducing one.

## 7. Dependency audit gate and SBOM

**Finding:** `ci.yml` already ran `pnpm audit --audit-level high` as a gating step (a non-zero exit
fails the job) — that half of the item was already done, just not yet recorded here. No SBOM was
generated anywhere.

**Disposition:** fixed. Added a `sbom` job to `ci.yml`, parallel to the test matrix (it only needs
the resolved dependency tree, not a DB driver, so it doesn't need to run twice). It installs the
workspace and runs `anchore/sbom-action` (Syft) to emit a CycloneDX JSON SBOM, uploaded as a build
artifact (`sbom-cyclonedx`, 90-day retention) on every push and PR. This is a GitHub Action, not a
new npm dependency — no rule-15 justification needed, and it never runs against production runtime
code, only CI.

## 8. Encryption key rotation (`crypto.rotate`)

**Finding:** the task type existed (`modules/crypto/jobs.ts`) but had no integration test
(`apps/api/test/crypto.test.ts` was new, unauthored) and no runbook. Writing the test surfaced a
real gap in the test itself, not the product code: it drove the task as the seeded tenant `owner`
of the system tenant, but `owner` only ever holds `TENANT_PERMISSIONS` (every non-`platform.*`
permission) — `platform.settings.write` is `platform_admin`-only, and `seedFirstOwner` never
grants `platform_admin`, even in the system tenant. Every other test that exercises a
`platform.*`-gated route (`settings.test.ts`, `tenants.test.ts`, `isolation/suite.test.ts`)
already works around this by `PATCH`-ing `roles: ['owner', 'platform_admin']` onto the seeded
owner before use; `crypto.test.ts` initially didn't, so all three task-invoking cases failed with
`403 forbidden` (the permission check in `runTask` runs before the step-up check, so a missing
permission surfaces as `forbidden`, not `step_up_required`) or a knock-on `422`.

**Disposition:** no code gap. Fixed the test to follow the established convention (grant
`platform_admin` to the owner before step-up). Also confirmed, while building the test fixture,
that `startTestApp({ tenants: [...] })` requires an explicit `TENANCY_MODE: 'multi'` /
`TENANCY_RESOLUTION: 'path'` config override — without it `TenantDbManager.routerFor` silently
routes every tenant's traffic to the system database (`mode === 'single'` short-circuits before
the per-tenant branch), which surfaced as the fixture's own tenant-seeding transaction
overwriting the system tenant's owner-count check. This is existing, working behavior (single
mode is supposed to collapse tenant routing onto the system database) that the new test's `beforeAll`
simply hadn't configured for multi-tenant use, same as every other multi-tenant integration test.

All four `crypto.test.ts` cases now pass: step-up is required, the task refuses to run outside
the system tenant, a full rotation re-encrypts every DSN/setting/MFA secret/channel token still on
the retired key and retires it only once every active tenant is covered, and a second run is a
verified no-op. See `docs/runbooks/rotate-encryption-keys.md` for the operator procedure. The
panel trigger needed no new UI — task types are driven by the generic `/v1/task-types` registry
and the existing Tasks tab (`apps/adminpanel/src/features/jobs/tasks-tab.tsx`); only the i18n
description key (`jobs:tasks.crypto.rotate.description`, `en`+`es`) was missing and has been added.

Pending manual verification: not run against a real multi-node deployment with live tenant
connection pools — only against the embedded-Postgres integration suite in this environment (see
the runbook's caveats).

## 9. Rate-limit review

**Finding:** two problems, one docs-only and one a real code bug.

- spec §12.4 documented only the three classes (`default`/`auth`/`mfa_verify`) and their defaults;
  it didn't mention that several routes declare a per-route `config.rateLimit` override
  (`/auth/reauth`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/invitations/accept`,
  `/auth/mfa/challenge` tightened to 10/minute; `POST /webhooks/meta` raised to 10000/minute;
  `/v1/client-errors`, `/v1/client-perf`, `/v1/invitations` with their own budgets), so the plan's
  "limits documented in §12.4 match code" criterion didn't hold.
- Writing a test to verify those overrides enforce independently (`/auth/password/forgot` and
  `/auth/password/reset` should each have their own 10/minute budget, not share one) failed:
  `apps/api/src/plugins/rate-limit.ts`'s `Store.child()` — called by `@fastify/rate-limit` whenever
  a route declares `config.rateLimit`, to scope that route's counter separately from the global one
  — read `routeOptions.method`/`routeOptions.url` directly, but the library actually passes the
  merged rate-limit params with the real route nested under `.routeInfo` (confirmed against the
  library's own bundled `RedisStore.child()`/`LocalStore.child()`). Both properties were always
  `undefined`, so `child()` always computed the same empty scope — every route sharing a class+key
  (all five tightened `/auth/*` routes, all IP-keyed under `auth`) silently collapsed onto one
  shared counter instead of getting the independent budget the override was supposed to grant. Not
  a security weakening (a shared budget is stricter than intended, not looser), but a real,
  pre-existing bug that contradicted the code's own header comment and the intended per-route
  design.

**Disposition:** fixed. `child()` now reads `routeOptions.routeInfo?.method`/`.url` (typed as
`Parameters<FastifyRateLimitStore['child']>[0]` to match the library's interface, cast through
`unknown` internally since its `.d.ts` doesn't declare `.routeInfo` even though the runtime shape
has it — see the comment in `rate-limit.ts`). spec §12.4 rewritten to describe the classification,
the deliberate IP-keying of `/auth/*` even when authenticated, and every documented per-route
override. New test in `auth.test.ts` (`rate limits the tightened /auth/* routes at 10/minute per IP
(§12.4)`) drives `/auth/password/forgot` to its 429 and asserts a same-class, same-key request to
`/auth/password/reset` is unaffected — this failed before the fix and passes after it. Full suite
(`pnpm --filter @mjolnir/api test`) re-run after the fix: 420 passed, 3 skipped, no regressions in
`integrations.test.ts` (webhook/outbound-quota 429 tests) or any other route relying on a per-route
override.

The separate account-lockout mechanism (`auth/throttle.ts`, spec §9.2/§9.8 — per-tenant,
per-subject failure counter in `auth_attempts`, distinct from this HTTP-level rate limiter) was
reviewed and confirmed out of scope for this item: already documented in spec.md and already
tested.

Nothing remains open from the Stage 9 security review.
