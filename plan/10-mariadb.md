# Stage 10 — MariaDB dialect

## Goal

`DB_DRIVER=mariadb` is a first-class choice: the DSL emits MySQL-core definitions, migrations exist for both schema groups, the SQL job queue and polling event bus work, and CI runs the full integration and isolation suites on both dialects.

## Scope

`packages/db/src/dialects/mariadb`, migrations under `migrations/mariadb/`, MariaDB implementations of dialect-specific pieces, scripts and compose support, CI matrix. No changes to module code are expected; any needed change is a bug in the dialect-agnostic layer and is fixed there.

## Depends on

Stages 5 and 6. Can run in parallel with 7 and 8.

## Tasks

### DSL and helpers (§7.1)
- [x] `mysql-core` emission for every builder: `char(36)` ids, `datetime(3)` UTC timestamps, `json`, emulated enums (`varchar` + check), `longblob` for bytes, decimal precision parity.
- [x] `packages/db/src/sql/` MariaDB implementations of `ilike()` (`LOWER(x) LIKE LOWER(?)` or collation), `jsonGet()` (`JSON_EXTRACT`/`JSON_UNQUOTE`), `nowUtc()` (`UTC_TIMESTAMP(3)`), `upsert()` (`INSERT … ON DUPLICATE KEY UPDATE`).
- [x] Review every repository for read-back-by-id after insert and absence of `RETURNING` on update/delete (the Stage 2 scan already enforces it; confirm with the MariaDB test run).

### Connections and locks (§7.2, §8.3)
- [x] `mysql2` pool factory (`timezone: 'Z'`, big numbers, typed dates), query logging with redaction; query timing through the shared `DbRouter` `onQuery` hook so `db.slow_query` (§17.5) works identically (no dialect-specific slow query warning).
- [x] Migration lock via `GET_LOCK`/`RELEASE_LOCK` in `dialects/mariadb`.

### Migrations (§8.1)
- [x] drizzle-kit config for MySQL; generate `migrations/mariadb/{tenant,system}/0001_init.sql` matching the Postgres version; a CI job asserts both folders have the same latest version number.
- [x] Runner supports both dialects; `pnpm db:*` commands unchanged.

### Stores (§12.1)
- [x] `JobQueue` SQL implementation over the single `jobs` table with `SELECT … FOR UPDATE SKIP LOCKED`, `run_at` for `opts.runAt`, retries/backoff, `cancel`, dead letters, stats; no cron scheduling inside the queue (the Stage 5 scheduler is dialect-agnostic); passes the Stage 5 parity suite including `runAt` and `cancel`.
- [x] `LockProvider` `sql` implementation verified on MariaDB for `withLock('scheduler', …)`; the migration lock keeps using `GET_LOCK`.
- [x] `EventBus` polling implementation over `events` (1 s interval, cursor by id, cleanup); passes the parity suite.
- [x] Confirm `sql` `SessionStore`, `CacheStore`, `RateLimitStore`, `LockProvider` work unchanged on MariaDB (upsert helper).

### Provisioning (§6.5)
- [x] Managed database creation for MariaDB (`CREATE DATABASE`, `CREATE USER`, `GRANT` limited to that database) using `DB_ADMIN_URL`.

### Tooling
- [x] `infra/docker-compose.yml` `mariadb` profile verified with healthcheck; generator derives `COMPOSE_PROFILES` and `SERVICES_DB_PORT` default `3306` for MariaDB.
- [x] `script/reconfigure.sh`: driver prompt, DSN scheme validation (`mysql://`), readiness wait for MariaDB.
- [x] `docs/runbooks/first-deploy.md` and `restore-from-backup.md` include MariaDB commands (`mysqldump`).

### CI (§18.5)
- [x] Matrix `DB_DRIVER ∈ {postgres, mariadb}` for integration and isolation suites; MinIO/Redis profiles unchanged.

## Deliverables

- Working MariaDB dialect, migrations, SQL queue, polling bus, CI matrix, docs.

## Acceptance criteria

1. `./script/reconfigure.sh` choosing `mariadb` on a clean clone results in a migrated, seeded system; `./script/service.sh start` brings everything up; login, MFA, settings, files, email, jobs and inbox work.
2. `pnpm test` and `pnpm test:isolation` pass with `DB_DRIVER=mariadb`; CI runs both dialects.
3. `pnpm db:status` shows the same version number on a Postgres and a MariaDB installation created from the same commit.
4. Provisioning a managed tenant on MariaDB creates `mj_t_<slug>` with a restricted user; the isolation suite passes in multi mode on MariaDB.
5. Two workers on MariaDB share the SQL queue without double processing, and the scheduler under the `LockProvider` lock runs each due cron once per schedule (one `cron_runs` row per tenant and occurrence); a routine creates its `tasks` row at the scheduled time.

## Status

**Acceptance met — 2026-09-23**, on a real MariaDB 11.8 in Docker (`TEST_MARIADB_ADMIN_URL`), with
Redis 7 for the Redis-gated suites. The checklist was ticked on 2026-09-21. The acceptance run later
found defects that the checklist had hidden:

- Seven repositories and stores read Postgres' `rowCount`, which is always 0 on mysql2. Invitation
  acceptance answered `invalid_token`; revocations, deletes and cleanups misreported. They now
  use `affectedRows()`.
- The SQL `JobQueue` and the polling `EventBus` were listed as passing the parity suite, but
  neither had a test. On a real server:
  - The queue could run one job on two workers.
  - Dead letters never showed up.
  - `retry`/`discard` touched live jobs.
  - Long errors overflowed `last_error`.
  - The bus created its own `events` table, clashing with the migrated one, so every publish
    failed.
  - The bus would replay 24 h of events on boot.

  Both are fixed and run in the shared parity suite of `stores.test.ts`.
- The test harness now drops managed tenant databases and users from the shared server.

| # | Result |
|---|---|
| 1 | Covered by the integration suite on MariaDB, not by hand. Login, MFA, settings, files, email, jobs and inbox pass. The `reconfigure.sh` + `service.sh` run with `DB_DRIVER=mariadb` is the `mariadb` leg of the CI matrix; it was not run on this workstation, whose dev stack is on Postgres. |
| 2 | Pass. `DB_DRIVER=mariadb` API suite: 27 files / 511 tests, 0 failures, including `test/isolation` (180) and the Redis/BullMQ suites. The Postgres run passes too. CI runs both dialects (`.github/workflows/ci.yml` matrix). |
| 3 | Pass. The latest versions match: tenant 8 and system 5 in both `migrations/*/…/schema-version.json`. `pnpm db:status` on the Postgres dev database prints `tenant schema v8/8, system schema v5/5`. |
| 4 | Pass. `provisions a managed tenant end to end and invites its owner` creates `<prefix>nova` with its restricted user on MariaDB. The isolation suite passes in multi mode. |
| 5 | Pass. `JobQueue (sql) with two workers` runs 40 jobs on two workers with concurrency 4; each runs exactly once. `scheduler.test.ts` (crons once per tenant and occurrence, routines) passes on MariaDB. |

## Out of scope

MySQL 8 certification (should work, not tested), Galera-specific behaviour, cross-dialect migration of an existing installation.

## Spec refs

§5.3, §5.7, §6.5, §7.1, §7.2, §8, §12.1, §12.5, §12.6, §18.5.
