# Stage 6 — Multi-tenant mode

## Goal

Setting `TENANCY_MODE=multi` and reconfiguring turns the installation into a platform: tenants are registered and provisioned (managed database or external DSN), resolved by subdomain, path or both, isolated end to end, and platform admins can impersonate under tenant rules. The mandatory isolation suite runs in CI.

## Scope

Tenant registry and lifecycle, resolution plugin, per-tenant cookies in practice, `/platform/*`, impersonation, platform panel, isolation suite, runbooks. Meta `channel_routes` are added in Stage 7.

## Depends on

Stage 5.

## Tasks

### Mode switch (§6.1)
- [ ] Boot check: `single` ↔ `multi` switching rules (refuse `single` with active non-system tenants); `/platform/*` mounted only in `multi`; panel hides/shows the platform section from `GET /auth/me`.
- [ ] `docs/runbooks/switch-tenancy-mode.md`.

### Registry and provisioning (§6.5)
- [ ] `tenants` service: create (slug validation, reserved list), update name/default locale, suspend/restore, delete (soft, 30 days), list with status and schema version.
- [ ] Provisioning job `tenant.provision` with idempotent steps `validate → create_db → store_dsn → migrate → seed → create_owner → activate`, each recorded in `tenant_migration_runs`; retry from failing step; abort → deprovision.
- [ ] Managed DB creation via `DB_ADMIN_URL` (dedicated role and database `TENANCY_DB_NAME_PREFIX<slug>`, least privilege); external DSN validation (connectivity, emptiness or known version, DDL rights).
- [ ] Optional per-tenant read-only DSN (`db_readonly_url_enc`) used by `TenantDbManager` to build the tenant `DbRouter`.
- [ ] `pnpm db:migrate:tenants` real implementation with `--tenant` and `--concurrency`; `pnpm db:status` per tenant; gating by `REQUIRED_TENANT_SCHEMA_VERSION`.
- [ ] Deprovision job (`tenant.deprovision`): optional dump to storage, drop managed DB and role after the grace period, never drop external DBs; deletes the tenant's `tenant_cron_state` rows and its `mj:<tenantId>:scheduler` cache entry.
- [ ] Suspension effects: revoke sessions (`SessionStore.deleteByTenant`), no scheduler fan-out and no routine runs while the tenant is not `active` (§12.6), localized suspended page. Restore recomputes `next_run_at` forward so no burst of missed runs happens.
- [ ] Registry cache in `CacheStore` (TTL 60 s, invalidated on mutation); the scheduler's tenant fan-out (§12.6) iterates this cached registry of `active` tenants and records per-tenant results in `tenant_cron_state`.

### Resolution (§6.3)
- [ ] Tenancy plugin computing the hint in the documented precedence (`X-Tenant` → API key prefix → signed tokens → path prefix → subdomain) for `subdomain`, `path` and `both`; error codes `tenant_not_found`, `tenant_suspended`, `tenant_unavailable`, `tenant_mismatch`.
- [ ] Auth plugin enforces session-tenant equality (`403 tenant_mismatch`).
- [ ] CORS configuration for subdomain topology (`https://<slug>.APP_BASE_DOMAIN`, admin subdomain, `SECURITY_CORS_EXTRA_ORIGINS`), off in path topology.
- [ ] Panel basename and slug computation for every mode/topology combination (§16.1); `/` redirect to `/admin` in path mode; login always to a specific tenant.
- [ ] Dev: Vite proxy keeps same origin; document `*.localhost` usage (§19.2). `infra/caddy/` examples verified for both topologies.

### Impersonation (§6.6)
- [ ] Settings `security.impersonation_enabled`, `security.support_access_role`, `security.impersonation_max_minutes` (tenant scope).
- [ ] `POST /platform/tenants/:id/impersonate { reason }` with `platform.tenants.impersonate`, step-up ≤ 5 min, tenant opt-in check, expiry, `impersonation_sessions` row, audit in both DBs, tenant cookie set, redirect URL returned.
- [ ] Principal kind `impersonation`: permissions from the tenant role only, `mfa_policy` satisfied by platform step-up, no `platform.*` in `ctx.permissions`, `impersonator_id` in audit rows.
- [ ] End conditions: expiry, logout, suspension, tenant disables impersonation (active sessions revoked); `impersonation.end` audit.
- [ ] Panel: impersonation banner with reason, expiry countdown and "end session"; tenant setting UI to disable impersonation or choose the support role.

### Platform panel (§16.2)
- [ ] Tenants list/detail: status, schema version, migration runs, actions (suspend, restore, migrate, impersonate, delete with step-up), provisioning wizard (slug, name, locale, owner email, managed/external with DSN test).
- [ ] Platform settings page (scope `platform`), platform *Jobs* page (dead letters with retry/discard), `GET /platform/health/tenants`.
- [ ] Platform *Crons* page (§16.2): mounts the `/platform/crons*` handlers written in Stage 5 (list with scope, state, `tenant_adjustable`, `orphaned`, exclusion/override counts; edit; run now for one tenant or fan-out; runs; per-tenant last state from `tenant_cron_state`).

### Isolation suite (§18.3)
- [ ] Suite runner in `apps/api/test/isolation/`: for every manifest entry, creates a resource in tenant A, requests it as tenant B (session and API key), with mismatched `X-Tenant`, and asserts 403/404 and untouched rows; asserts cache/storage/job key prefixes recorded by test hooks.
- [ ] Route coverage check: any `/v1/*` route not in the manifest fails the suite.
- [ ] Scheduler isolation cases (§18.3): a routine of tenant A never runs with the `ctx` of tenant B (asserted with a test task type that records `ctx.tenant.id`); tenant B cannot list, read or cancel tasks of A (404) nor see A's `cron_runs`; a foreign `X-Tenant` on `/v1/crons/*`, `/v1/scheduled-tasks/*` and `/v1/tasks/*` returns 403.
- [ ] `pnpm test:isolation` root script and CI job.

### Tests
- [ ] Integration: provisioning happy path (managed, with a local Postgres cluster in CI), retry after induced failure at each step, external DSN validation errors, suspension revokes sessions and stops fan-out, restore does not replay missed runs, deprovision removes `tenant_cron_state`, resolution matrix (mode × topology × hint source), impersonation lifecycle and permission boundaries, mode switch refusal; `POST /platform/crons/:key/run { tenantId }` enqueues exactly one job with that `tenantId`, and without `tenantId` one per `active` tenant.
- [ ] Panel tests for basename computation.

### Runbooks (§19.4)
- [ ] `provision-tenant.md`, `suspend-restore-tenant.md`, `switch-resolution-topology.md`, `enable-readonly-replica.md`, `restore-from-backup.md` (procedure to re-register a DSN).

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
