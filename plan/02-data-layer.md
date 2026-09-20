# Stage 2 — Data layer

## Goal

`packages/db` provides the dialect-agnostic table layer, both schema groups, migrations for Postgres, the `db:*` commands, `DbRouter` with read-only routing, `TenantDbManager`, and the `ctx` plugin. The system runs in `single` mode with the system tenant as the only tenant, and `audit_log` is in place.

## Scope

Everything about defining, migrating and accessing data. MariaDB generation is deferred to Stage 10, but the DSL and the forbidden-features rules apply from now on so Stage 10 is a dialect addition, not a rewrite.

## Depends on

Stage 1.

## Tasks

### DSL (§7.1)
- [x] `packages/db/src/dsl/`: `t.table`, `t.id` (UUIDv7 default via app), `t.uuidRef`, `t.text`, `t.varchar`, `t.integer`, `t.bigint`, `t.boolean`, `t.timestamp`, `t.json`, `t.enum`, `t.bytes`, `t.decimal`, `t.index`, `t.unique`, `t.foreignKey`; emits `pg-core` definitions now, `mysql-core` in Stage 10, chosen by `DB_DRIVER`.
- [x] `packages/db/src/sql/` helpers with a Postgres implementation and a documented MariaDB slot: `ilike()`, `jsonGet()`, `nowUtc()`, `upsert()`.
- [x] ESLint rule `no-direct-db-import` (from Stage 1 placeholder): forbids importing `drizzle-orm/pg-core`, `drizzle-orm/mysql-core`, `pg`, `mysql2` outside `packages/db`.
- [x] Lint rule or test that scans shared code for forbidden tokens (`jsonb`, `RETURNING` on update/delete, `ILIKE`, `LISTEN`, `NOTIFY`, `pg_advisory`).

### Schemas (§7.5, §7.6)
- [x] `schema/tenant/`: `users`, `roles`, `role_permissions`, `user_roles`, `invitations`, `password_resets`, `api_keys`, `mfa_methods`, `mfa_challenges`, `mfa_recovery_codes`, `settings`, `audit_log`, `files`, `email_log`. (Integration, translation and AI tables are added by their stages; `cron_overrides`, `scheduled_tasks`, `tasks` and `cron_runs` by Stage 5.)
- [x] `schema/platform/`: `tenants`, `tenant_migration_runs`, `sessions`, `auth_attempts`, `impersonation_sessions`, `encryption_keys`, `cache_entries`, `rate_limits`, `locks`, `events`. (`cron_schedules` and `tenant_cron_state` are added by Stage 5; `channel_routes`, `webhook_events` and the SQL queue table `jobs` by theirs.)
- [x] DTO types in `packages/schemas` for every table exposed by the API; repositories return DTOs (§7.7).

### Migrations (§8)
- [x] drizzle-kit configs per group reading `packages/db/.env`; `pnpm db:generate:tenant` and `pnpm db:generate:system` write to `migrations/postgres/{tenant,system}/`.
- [x] Migration runner with dialect lock (`pg_advisory_lock` in `dialects/postgres`), group order for the system DB (tenant then system), `tenant_migration_runs` recording, `REQUIRED_TENANT_SCHEMA_VERSION` export.
- [x] `pnpm db:migrate:system`, `pnpm db:migrate:tenants` (in `single` mode: no-op with a message), `pnpm db:status`.
- [x] `pnpm seed`: system tenant row (`slug = admin`, `is_system = true`, `db_mode = managed`, `db_url_enc` = encrypted `DB_URL`), roles `owner|admin|member|viewer|platform_admin`, permission catalog rows, default settings, first owner user when `users` is empty (printed once). Idempotent.
- [x] `script/reconfigure.sh` steps 9–11 now call the real targets.

### Access (§7.2–§7.4)
- [x] `packages/crypto` (needed here for DSNs): AES-256-GCM envelope with `kid` and AAD, `KeyProvider` `env`, helpers `sha256`, `hmac`, `timingSafeEqual`, `randomToken`; unit tests including AAD mismatch and unknown kid.
- [x] Postgres pool factory with `DB_POOL_*`, `statement_timeout`, `application_name`, query logging under `DB_LOG_QUERIES` with parameter redaction.
- [x] `DbRouter`: `read`, `write`, `transaction`, `primary`; `withReplicas` when a read-only DSN exists; sticky-primary flag per request/job; query timing hook `onQuery({ sql, durationMs, pool, rows })` shared by every dialect and consumed by `perf.ts` (`db.slow_query` above `perf.slow_query_ms`, normalized SQL without parameters, §17.5); integration test that proves reads go to the replica pool until the first write.
- [x] `TenantDbManager`: lazy routers, LRU with `TENANCY_MAX_TENANT_POOLS`, per-tenant pool size, schema-version gating, status gating; in `single` mode it only serves the system tenant from `DB_URL`/`DB_READONLY_URL`.
- [x] `ctx` plugin (§6.4): builds `request.ctx` with tenant (system tenant in single mode), `db`, `principal: anonymous` (auth comes in Stage 3), `locale` (simple `Accept-Language` for now), `requestId`, `log`, `audit()`; `jobs`/`cache`/`storage` are stubs until their stages.
- [x] `audit_log` repository: append-only insert in the current transaction (§11.3); `GET /v1/audit` read route (permission enforcement arrives in Stage 3, route is registered with `permission: 'audit.read'` metadata already).
- [x] `/health/ready` reports system DB and replica status (§17.3).

### Tests (§18)
- [x] `apps/api/test/support/`: app factory with a fresh database per test file (testcontainers or compose DB + `CREATE DATABASE`), migration + seed on setup.
- [x] Integration tests for migrations (fresh DB reaches `REQUIRED_TENANT_SCHEMA_VERSION`, second run is a no-op, lock prevents concurrent runs), `DbRouter`, `TenantDbManager` eviction, seed idempotency.
- [x] Isolation manifest file created (`apps/api/test/isolation/manifest.ts`) with the audit route registered; the suite runner is written in Stage 6 but the manifest is maintained from now.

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

## Status

**Done — 2026-09-19.** Every task above is implemented. Docker and a local Postgres are not
installed on the workstation, so every database-backed criterion was run against an embedded
Postgres (`@mjolnir/db/testing`, `embedded-postgres`), which is also what the integration tests use:

| # | Result |
|---|---|
| 1 | Pass. On an empty database `pnpm db:status` prints `tenant 0/1 · system 0/1`; `pnpm db:migrate:system` applies `0000_init` for both groups (14 tenant tables, 10 platform tables); `pnpm db:migrate:tenants` prints `single mode: no tenant databases to migrate`; `pnpm seed` creates the system tenant, 5 roles, the permission catalog, 18 default settings and `owner@localhost`, printing the password once; the second `seed` prints nothing new and the second `migrate` applies 0. The `tsup` bundle (`node dist/main.js`) serves `/health/ready` with `db: ok`, answers `404 tenant_not_found` to a foreign `X-Tenant` and `{ items: [], nextCursor: null }` on `/v1/audit`. |
| 2 | Pass. `MJOLNIR_ASSUME_DEFAULTS=1 ./script/reconfigure.sh` with `SERVICES_DB_MANAGED=false` and `DB_URL` pointing to the embedded server generates the secrets (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_STATE_SECRET`), migrates, seeds and prints the owner credentials in the summary. With `SERVICES_DB_MANAGED=true` and no Docker, steps 9–11 skip with a warning as in Stage 1. |
| 3 | Pass. `packages/db/test/router.test.ts` starts a primary and a second database, proves reads hit the replica, that a write flips the request to the primary, and that a transaction joins `write` through `AsyncLocalStorage`. |
| 4 | Pass. `packages/db/test/no-direct-db-import.test.ts` and `packages/db/test/forbidden-features.test.ts` fail on deliberately wrong sources and pass on the repository (`pnpm lint` and `pnpm test`). |
| 5 | Pass. `packages/crypto/test/crypto.test.ts` covers round-trip, tampered ciphertext, wrong AAD, unknown `kid`, and decrypting with a retired key while encrypting with the active one. |
| 6 | Pass. §7.5/§7.6 now say which tables exist since Stage 2 (exactly the ones in `schema/tenant` and `schema/platform`); `packages/config/test/spec-sync.test.ts` keeps §5.3 and `mjolnir.config.example` identical, and every `DB_*` / `TENANCY_*` key read by `packages/db` is in both. |

Decisions recorded in `spec.md` during the stage: path hint read from `Referer` (§6.3), `403 tenant_mismatch`
on `/platform/*`, `404` for a foreign hint in single mode, `config.tenant = false` for client reports,
`503 service_unavailable` without a data layer (§6.3), `RequestDb` / `forRequest()` and transaction joining
(§6.4, §7.3), `0000_init.sql` naming (§8.1), the `app.routeTable` completeness test (§18.3), and the bundle
dependency rule (§4.1).
