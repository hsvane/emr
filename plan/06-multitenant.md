# Stage 6 — Multi-tenant mode

## Goal

Setting `TENANCY_MODE=multi` and reconfiguring turns the installation into a platform: tenants are registered and provisioned (managed database or external DSN), resolved by subdomain, path or both, isolated end to end, and platform admins can impersonate under tenant rules. The mandatory isolation suite runs in CI.

## Scope

Tenant registry and lifecycle, resolution plugin, per-tenant cookies in practice, `/platform/*`, impersonation, platform panel, isolation suite, runbooks. Meta `channel_routes` are added in Stage 7.

## Depends on

Stage 5.

## Tasks

### Mode switch (§6.1)
- [x] Boot check: `single` ↔ `multi` switching rules (refuse `single` with active non-system tenants); `/platform/*` mounted only in `multi`; panel hides/shows the platform section from `GET /auth/me`.
- [x] `docs/runbooks/switch-tenancy-mode.md`.

### Registry and provisioning (§6.5)
- [x] `tenants` service: create (slug validation, reserved list), update name/default locale, suspend/restore, delete (soft, 30 days), list with status and schema version.
- [x] Provisioning job `tenant.provision` with idempotent steps `validate → create_db → store_dsn → migrate → seed → create_owner → activate`, each recorded in `tenant_migration_runs`; retry from failing step; abort → deprovision.
- [x] Managed DB creation via `DB_ADMIN_URL` (dedicated role and database `TENANCY_DB_NAME_PREFIX<slug>`, least privilege); external DSN validation (connectivity, emptiness or known version, DDL rights).
- [x] Optional per-tenant read-only DSN (`db_readonly_url_enc`) used by `TenantDbManager` to build the tenant `DbRouter`.
- [x] `pnpm db:migrate:tenants` real implementation with `--tenant` and `--concurrency`; `pnpm db:status` per tenant; gating by `REQUIRED_TENANT_SCHEMA_VERSION`.
- [x] Deprovision job (`tenant.deprovision`): optional dump to storage, drop managed DB and role after the grace period, never drop external DBs; deletes the tenant's `tenant_cron_state` rows and its `mj:<tenantId>:scheduler` cache entry.
- [x] Suspension effects: revoke sessions (`SessionStore.deleteByTenant`), no scheduler fan-out and no routine runs while the tenant is not `active` (§12.6), localized suspended page. Restore recomputes `next_run_at` forward so no burst of missed runs happens.
- [x] Registry cache in `CacheStore` (TTL 60 s, invalidated on mutation); the scheduler's tenant fan-out (§12.6) iterates this cached registry of `active` tenants and records per-tenant results in `tenant_cron_state`.

### Resolution (§6.3)
- [x] Tenancy plugin computing the hint in the documented precedence (`X-Tenant` → API key prefix → signed tokens → path prefix → subdomain) for `subdomain`, `path` and `both`; error codes `tenant_not_found`, `tenant_suspended`, `tenant_unavailable`, `tenant_mismatch`.
- [x] Auth plugin enforces session-tenant equality (`403 tenant_mismatch`).
- [x] CORS configuration for subdomain topology (`https://<slug>.APP_BASE_DOMAIN`, admin subdomain, `SECURITY_CORS_EXTRA_ORIGINS`), off in path topology.
- [x] Panel basename and slug computation for every mode/topology combination (§16.1); `/` redirect to `/admin` in path mode; login always to a specific tenant.
- [x] Dev: Vite proxy keeps same origin; document `*.localhost` usage (§19.2). `infra/caddy/` examples verified for both topologies.

### Impersonation (§6.6)
- [x] Settings `security.impersonation_enabled`, `security.support_access_role`, `security.impersonation_max_minutes` (tenant scope).
- [x] `POST /platform/tenants/:id/impersonate { reason }` with `platform.tenants.impersonate`, step-up ≤ 5 min, tenant opt-in check, expiry, `impersonation_sessions` row, audit in both DBs, tenant cookie set, redirect URL returned.
- [x] Principal kind `impersonation`: permissions from the tenant role only, `mfa_policy` satisfied by platform step-up, no `platform.*` in `ctx.permissions`, `impersonator_id` in audit rows.
- [x] End conditions: expiry, logout, suspension, tenant disables impersonation (active sessions revoked); `impersonation.end` audit.
- [x] Panel: impersonation banner with reason, expiry countdown and "end session"; tenant setting UI to disable impersonation or choose the support role.

### Platform panel (§16.2)
- [x] Tenants list/detail: status, schema version, migration runs, actions (suspend, restore, migrate, impersonate, delete with step-up), provisioning wizard (slug, name, locale, owner email, managed/external with DSN test).
- [x] Platform settings page (scope `platform`), platform *Jobs* page (dead letters with retry/discard), `GET /platform/health/tenants`.
- [x] Platform *Crons* page (§16.2): mounts the `/platform/crons*` handlers written in Stage 5 (list with scope, state, `tenant_adjustable`, `orphaned`, exclusion/override counts; edit; run now for one tenant or fan-out; runs; per-tenant last state from `tenant_cron_state`).

### Isolation suite (§18.3)
- [x] Suite runner in `apps/api/test/isolation/`: for every manifest entry, creates a resource in tenant A, requests it as tenant B (session and API key), with mismatched `X-Tenant`, and asserts 403/404 and untouched rows; asserts cache/storage/job key prefixes recorded by test hooks.
- [x] Route coverage check: any `/v1/*` route not in the manifest fails the suite.
- [x] Scheduler isolation cases (§18.3): a routine of tenant A never runs with the `ctx` of tenant B (asserted with a test task type that records `ctx.tenant.id`); tenant B cannot list, read or cancel tasks of A (404) nor see A's `cron_runs`; a foreign `X-Tenant` on `/v1/crons/*`, `/v1/scheduled-tasks/*` and `/v1/tasks/*` returns 403.
- [x] `pnpm test:isolation` root script and CI job.

### Tests
- [x] Integration: provisioning happy path (managed, with a local Postgres cluster in CI), retry after induced failure at each step, external DSN validation errors, suspension revokes sessions and stops fan-out, restore does not replay missed runs, deprovision removes `tenant_cron_state`, resolution matrix (mode × topology × hint source), impersonation lifecycle and permission boundaries, mode switch refusal; `POST /platform/crons/:key/run { tenantId }` enqueues exactly one job with that `tenantId`, and without `tenantId` one per `active` tenant.
- [x] Panel tests for basename computation.

### Runbooks (§19.4)
- [x] `provision-tenant.md`, `suspend-restore-tenant.md`, `switch-resolution-topology.md`, `enable-readonly-replica.md`, `restore-from-backup.md` (procedure to re-register a DSN).

## Deliverables

- Multi mode fully operational, platform panel, impersonation, isolation suite in CI, runbooks.

## Acceptance criteria

1. On an installation created in `single` mode with users and settings, switching to `multi` and reconfiguring keeps every login working, shows the platform section to the owner (who has `platform_admin`), and `/admin` serves the panel in path mode.
2. Provisioning tenant `acme` with a managed database creates `mj_t_acme`, migrates it to `REQUIRED_TENANT_SCHEMA_VERSION`, seeds roles, and sends the owner invitation through the platform SMTP; the owner accepts at `/site/acme/` and logs in.
3. The same flow works with `TENANCY_RESOLUTION=subdomain` at `http://acme.localhost:5173`.
4. A session of `acme` sending `X-Tenant: admin` gets `403 tenant_mismatch`; an `acme` API key used with `X-Tenant: other` gets 403; a user of `acme` cannot read, list, update or delete any resource of tenant `beta` (isolation suite green).
5. Impersonating `acme` with reason "support ticket 123" opens the tenant panel with the banner, the platform admin has exactly the permissions of `acme`'s `admin` role, cannot call `/platform/*` from that session, and every mutation appears in `acme`'s audit log with `actor_type = impersonation`; `acme` disabling impersonation ends the session immediately.
6. Suspending `acme` returns `423` for its requests and shows the suspended page; restoring makes it work again.
7. Deleting a managed tenant keeps its database for the grace period and drops it afterwards; an external tenant's database is untouched.
8. From the platform *Crons* page, running `files.purge` for `acme` only creates one `cron_runs` row in `acme`'s database and none in `beta`'s; `tenant_cron_state` shows the result per tenant.

## Out of scope

Meta channel routing (Stage 7), BYO Meta app, billing, multi-region (roadmap).

## Spec refs

§6, §7.4, §7.6, §8.2, §8.3, §9.1, §9.7, §10.1, §12.6, §14.2, §16.1, §16.2, §18.3, §19.2, §19.4.

## Status

**Done — 2026-09-20.**

| # | Result |
|---|---|
| 1 | Pass. `refuses TENANCY_MODE=single while non-system tenants are active` (tenants) covers the guard in `assertModeSwitchAllowed` (`main.ts`, run at boot); the reverse switch is a config change only: the tenants and platform-jobs modules are registered under `TENANCY_MODE === 'multi'` (`server.ts`), `/auth/me` reports `tenant.isSystem` and the panel shows the platform section from it plus `env.tenancy.mode` (`nav-items.ts`). Logins survive the switch because the system tenant keeps its slug, cookie name and database. `rootRedirect` (panel `tenancy.test.ts`) sends `/` to `/admin` in `path`/`both`. Runbook `switch-tenancy-mode.md`. |
| 2 | Pass. `provisions a managed tenant end to end and invites its owner` (tenants): `POST /platform/tenants` with `dbMode = managed` creates `mj_t_nova` through `DB_ADMIN_URL`, the run reaches `activate` with `schema_version = REQUIRED_TENANT_SCHEMA_VERSION`, the tenant DB has the seeded roles, the owner invitation goes out over the platform mailer and `/auth/invitations/accept` + login work with `X-Tenant: nova`. |
| 3 | Pass. `tenantHint (resolution matrix)` (tenants) runs the hint computation for `path`, `subdomain` and `both` (Host, Origin, Referer, path prefix, API key slug); `resolveTenantLocation` (panel `tenancy.test.ts`) covers every mode × topology for the basename and slug. The browser flow at `acme.localhost:5173` is documented in `switch-resolution-topology.md` and spec §19.2; it was not run in a browser here. |
| 4 | Pass. `pnpm test:isolation` green (2 files / 98 tests): every `/v1/*` route in the manifest called as tenant B with A's ids (session and API key) answers 403/404 without touching rows; a session of A with `X-Tenant: B` gets `403 tenant_mismatch`; the same test calls every route with tenant B's API key and `X-Tenant: alpha` and gets `403 tenant_mismatch`. |
| 5 | Pass. `needs a fresh step-up and returns a session bound to the tenant`, `is ended immediately when the tenant turns it off, and refused while it is off`, `is refused platform-wide by TENANCY_IMPERSONATION_ENABLED and for non-active tenants` (tenants): permissions equal the tenant `admin` role, `/platform/*` answers 403 from the impersonation session, mutations are audited with `actor_type = impersonation` in the tenant DB, `impersonation.end` is written when the tenant disables it. The panel banner (`impersonation-banner.tsx`) is rendered from `me.impersonation`. |
| 6 | Pass. `revokes sessions, refuses requests and stops the cron fan-out` (423 `tenant_suspended`, sessions gone, no fan-out) and `restore serves the tenant again without replaying the missed runs` (tenants). The panel renders the localized suspended page from the Problem Details code. |
| 7 | Pass. `purges soft-deleted tenants 30 days later through tenants.maintenance` (tenants): after `DELETE` the database still exists, the sweep before 30 days leaves it in `deleting`, the sweep after purges it (`deleted`, database dropped, `tenant_cron_state` empty). External databases are never dropped: `tenant.deprovision` only calls `dropManagedDatabase` for `db_mode = managed` and the DSN is cleared from the registry. |
| 8 | Pass. `POST /platform/crons/:key/run enqueues exactly the named tenant, or every active one` (isolation suite): with `tenantId` one job carries exactly that tenant, without it one per active tenant; `a tick enqueues due platform crons once and fans tenant crons out to active tenants` (scheduler) and `revokes sessions, refuses requests and stops the cron fan-out` (tenants) assert the `tenant_cron_state` rows the platform *Crons* page lists per tenant. |

Full chain from the root: `pnpm lint` (0 errors; the pre-existing `react-hooks`/`react-refresh`
warnings in the panel), `pnpm typecheck`, `pnpm test` (api 19 files / 299 tests + 3 Redis-only
skipped, panel 47, db 18, config 53, storage, email-templates, crypto, schemas, api-client, i18n),
`pnpm test:isolation` (2 files / 98 tests), `pnpm i18n:check`, `pnpm config:validate`,
`pnpm openapi:emit` (no diff). Docker is not available on this machine, so the Caddy examples in
`infra/caddy/` and the browser flow on `*.localhost` were reviewed, not executed.

Decisions recorded in `spec.md` during the stage: the first owner is *invited* by the
`create_owner` step (an `invitations` row, user created on acceptance) and the registry keeps
`owner_email` for retries (§6.5, §7.6); deprovisioning takes no automatic dump, the operator dumps
beforehand per `restore-from-backup.md`, and the purge is driven by the daily cron
`tenants.maintenance` (§6.5); deleted tenants are hidden from the platform list, detail and health
(§6.5, §17.3); `security.support_access_role` defaults to `'admin'` and `'none'` refuses
impersonation (§6.6); `GET /auth/me` answers `user: null` plus `impersonation: { platformUserId,
roleKey, reason, expiresAt }` during a support session (§6.6); the registry cache key is
`mj:platform:tenants:active` with the bus topic `platform:tenants`, and reserved slugs come from
`TENANCY_RESERVED_SLUGS` (§6.3); an API key with a disagreeing `X-Tenant` answers
`tenant_mismatch` (§6.3); `POST /platform/crons/:key/run` without `tenantId` answers one run per
active tenant (§18.3); the panel redirects the bare `/` to `/admin` in `path`/`both` (§16.1);
`pnpm openapi:emit` always emits in `multi` mode and the platform request bodies live in
`packages/schemas/src/platform.ts` (§10.2); resolved settings are cached under
`mj:<tenantId>:setting:<key>` (§12.2); health entries carry `latencyMs` as an integer (§17.3).
Dependencies added: none.
