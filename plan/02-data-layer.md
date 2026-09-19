# Stage 2 — Data layer

## Goal

`packages/db` provides the dialect-agnostic table layer, both schema groups, migrations for Postgres, the `db:*` commands, `DbRouter` with read-only routing, `TenantDbManager`, and the `ctx` plugin. The system runs in `single` mode with the system tenant as the only tenant, and `audit_log` is in place.

## Scope

Everything about defining, migrating and accessing data. MariaDB generation is deferred to Stage 10, but the DSL and the forbidden-features rules apply from now on so Stage 10 is a dialect addition, not a rewrite.

## Depends on

Stage 1.

## Tasks

### DSL (§7.1)
- [ ] `packages/db/src/dsl/`: `t.table`, `t.id` (UUIDv7 default via app), `t.uuidRef`, `t.text`, `t.varchar`, `t.integer`, `t.bigint`, `t.boolean`, `t.timestamp`, `t.json`, `t.enum`, `t.bytes`, `t.decimal`, `t.index`, `t.unique`, `t.foreignKey`; emits `pg-core` definitions now, `mysql-core` in Stage 10, chosen by `DB_DRIVER`.
- [ ] `packages/db/src/sql/` helpers with a Postgres implementation and a documented MariaDB slot: `ilike()`, `jsonGet()`, `nowUtc()`, `upsert()`.
- [ ] ESLint rule `no-direct-db-import` (from Stage 1 placeholder): forbids importing `drizzle-orm/pg-core`, `drizzle-orm/mysql-core`, `pg`, `mysql2` outside `packages/db`.
- [ ] Lint rule or test that scans shared code for forbidden tokens (`jsonb`, `RETURNING` on update/delete, `ILIKE`, `LISTEN`, `NOTIFY`, `pg_advisory`).

### Schemas (§7.5, §7.6)
- [ ] `schema/tenant/`: `users`, `roles`, `role_permissions`, `user_roles`, `invitations`, `password_resets`, `api_keys`, `mfa_methods`, `mfa_challenges`, `mfa_recovery_codes`, `settings`, `audit_log`, `files`, `email_log`. (Integration, translation and AI tables are added by their stages; `cron_overrides`, `scheduled_tasks`, `tasks` and `cron_runs` by Stage 5.)
- [ ] `schema/platform/`: `tenants`, `tenant_migration_runs`, `sessions`, `auth_attempts`, `impersonation_sessions`, `encryption_keys`, `cache_entries`, `rate_limits`, `locks`, `events`. (`cron_schedules` and `tenant_cron_state` are added by Stage 5; `channel_routes`, `webhook_events` and the SQL queue table `jobs` by theirs.)
- [ ] DTO types in `packages/schemas` for every table exposed by the API; repositories return DTOs (§7.7).

### Migrations (§8)
- [ ] drizzle-kit configs per group reading `packages/db/.env`; `pnpm db:generate:tenant` and `pnpm db:generate:system` write to `migrations/postgres/{tenant,system}/`.
- [ ] Migration runner with dialect lock (`pg_advisory_lock` in `dialects/postgres`), group order for the system DB (tenant then system), `tenant_migration_runs` recording, `REQUIRED_TENANT_SCHEMA_VERSION` export.
- [ ] `pnpm db:migrate:system`, `pnpm db:migrate:tenants` (in `single` mode: no-op with a message), `pnpm db:status`.
- [ ] `pnpm seed`: system tenant row (`slug = admin`, `is_system = true`, `db_mode = managed`, `db_url_enc` = encrypted `DB_URL`), roles `owner|admin|member|viewer|platform_admin`, permission catalog rows, default settings, first owner user when `users` is empty (printed once). Idempotent.
- [ ] `script/reconfigure.sh` steps 9–11 now call the real targets.

### Access (§7.2–§7.4)
- [ ] `packages/crypto` (needed here for DSNs): AES-256-GCM envelope with `kid` and AAD, `KeyProvider` `env`, helpers `sha256`, `hmac`, `timingSafeEqual`, `randomToken`; unit tests including AAD mismatch and unknown kid.
- [ ] Postgres pool factory with `DB_POOL_*`, `statement_timeout`, `application_name`, query logging under `DB_LOG_QUERIES` with parameter redaction.
- [ ] `DbRouter`: `read`, `write`, `transaction`, `primary`; `withReplicas` when a read-only DSN exists; sticky-primary flag per request/job; query timing hook `onQuery({ sql, durationMs, pool, rows })` shared by every dialect and consumed by `perf.ts` (`db.slow_query` above `perf.slow_query_ms`, normalized SQL without parameters, §17.5); integration test that proves reads go to the replica pool until the first write.
- [ ] `TenantDbManager`: lazy routers, LRU with `TENANCY_MAX_TENANT_POOLS`, per-tenant pool size, schema-version gating, status gating; in `single` mode it only serves the system tenant from `DB_URL`/`DB_READONLY_URL`.
- [ ] `ctx` plugin (§6.4): builds `request.ctx` with tenant (system tenant in single mode), `db`, `principal: anonymous` (auth comes in Stage 3), `locale` (simple `Accept-Language` for now), `requestId`, `log`, `audit()`; `jobs`/`cache`/`storage` are stubs until their stages.
- [ ] `audit_log` repository: append-only insert in the current transaction (§11.3); `GET /v1/audit` read route (permission enforcement arrives in Stage 3, route is registered with `permission: 'audit.read'` metadata already).
- [ ] `/health/ready` reports system DB and replica status (§17.3).

### Tests (§18)
- [ ] `apps/api/test/support/`: app factory with a fresh database per test file (testcontainers or compose DB + `CREATE DATABASE`), migration + seed on setup.
- [ ] Integration tests for migrations (fresh DB reaches `REQUIRED_TENANT_SCHEMA_VERSION`, second run is a no-op, lock prevents concurrent runs), `DbRouter`, `TenantDbManager` eviction, seed idempotency.
- [ ] Isolation manifest file created (`apps/api/test/isolation/manifest.ts`) with the audit route registered; the suite runner is written in Stage 6 but the manifest is maintained from now.

## Deliverables

- `packages/db` with DSL, schemas, migrations, runner, CLI.
- `packages/crypto`.
- `ctx` plugin and `audit_log` module.
- Updated `reconfigure.sh` performing migrate and seed.

## Acceptance criteria

1. From a clean database, `pnpm db:migrate:system` creates every table of §7.5 and §7.6 (as scoped above); `pnpm db:status` prints the version and `pnpm seed` prints the first owner credentials once and nothing on the second run.
2. `./script/reconfigure.sh` on a clean clone ends with a migrated and seeded database.
3. With `DB_READONLY_URL` pointing to a second database (or a replica), the `DbRouter` integration test shows `SELECT`s on the replica and, after an insert in the same request, on the primary.
4. Forbidden-feature scan and `no-direct-db-import` lint fail on a deliberately wrong file and pass on the repository.
5. `packages/crypto` round-trips, rejects tampered ciphertext and wrong AAD, and decrypts with a retired key while encrypting with the active one.
6. `spec.md` §7.5/§7.6 list exactly the tables that exist; §5.3 includes every key consumed by `packages/db`.

## Out of scope

Login and principals (Stage 3), settings values UI (Stage 4), stores on Redis (Stage 5), multi-tenant provisioning (Stage 6), MariaDB generation (Stage 10).

## Spec refs

§6.2, §6.4, §7, §8, §11.3, §14.4, §17.3, §17.5, §18.2.
