# Stage 10 — MariaDB dialect

## Goal

`DB_DRIVER=mariadb` is a first-class choice: the DSL emits MySQL-core definitions, migrations exist for both schema groups, the SQL job queue and polling event bus work, and CI runs the full integration and isolation suites on both dialects.

## Scope

`packages/db/src/dialects/mariadb`, migrations under `migrations/mariadb/`, MariaDB implementations of dialect-specific pieces, scripts and compose support, CI matrix. No changes to module code are expected; any needed change is a bug in the dialect-agnostic layer and is fixed there.

## Depends on

Stages 5 and 6. Can run in parallel with 7 and 8.

## Tasks

### DSL and helpers (§7.1)
- [ ] `mysql-core` emission for every builder: `char(36)` ids, `datetime(3)` UTC timestamps, `json`, emulated enums (`varchar` + check), `longblob` for bytes, decimal precision parity.
- [ ] `packages/db/src/sql/` MariaDB implementations of `ilike()` (`LOWER(x) LIKE LOWER(?)` or collation), `jsonGet()` (`JSON_EXTRACT`/`JSON_UNQUOTE`), `nowUtc()` (`UTC_TIMESTAMP(3)`), `upsert()` (`INSERT … ON DUPLICATE KEY UPDATE`).
- [ ] Review every repository for read-back-by-id after insert and absence of `RETURNING` on update/delete (the Stage 2 scan already enforces it; confirm with the MariaDB test run).

### Connections and locks (§7.2, §8.3)
- [ ] `mysql2` pool factory (`timezone: 'Z'`, big numbers, typed dates), query logging with redaction; query timing through the shared `DbRouter` `onQuery` hook so `db.slow_query` (§17.5) works identically (no dialect-specific slow query warning).
- [ ] Migration lock via `GET_LOCK`/`RELEASE_LOCK` in `dialects/mariadb`.

### Migrations (§8.1)
- [ ] drizzle-kit config for MySQL; generate `migrations/mariadb/{tenant,system}/0001_init.sql` matching the Postgres version; a CI job asserts both folders have the same latest version number.
- [ ] Runner supports both dialects; `pnpm db:*` commands unchanged.

### Stores (§12.1)
- [ ] `JobQueue` SQL implementation over the single `jobs` table with `SELECT … FOR UPDATE SKIP LOCKED`, `run_at` for `opts.runAt`, retries/backoff, `cancel`, dead letters, stats; no cron scheduling inside the queue (the Stage 5 scheduler is dialect-agnostic); passes the Stage 5 parity suite including `runAt` and `cancel`.
- [ ] `LockProvider` `sql` implementation verified on MariaDB for `withLock('scheduler', …)`; the migration lock keeps using `GET_LOCK`.
- [ ] `EventBus` polling implementation over `events` (1 s interval, cursor by id, cleanup); passes the parity suite.
- [ ] Confirm `sql` `SessionStore`, `CacheStore`, `RateLimitStore`, `LockProvider` work unchanged on MariaDB (upsert helper).

### Provisioning (§6.5)
- [ ] Managed database creation for MariaDB (`CREATE DATABASE`, `CREATE USER`, `GRANT` limited to that database) using `DB_ADMIN_URL`.

### Tooling
- [ ] `infra/docker-compose.yml` `mariadb` profile verified with healthcheck; generator derives `COMPOSE_PROFILES` and `SERVICES_DB_PORT` default `3306` for MariaDB.
- [ ] `script/reconfigure.sh`: driver prompt, DSN scheme validation (`mysql://`), readiness wait for MariaDB.
- [ ] `docs/runbooks/first-deploy.md` and `restore-from-backup.md` include MariaDB commands (`mariadb-dump`).

### CI (§18.5)
- [ ] Matrix `DB_DRIVER ∈ {postgres, mariadb}` for integration and isolation suites; MinIO/Redis profiles unchanged.

## Deliverables

- Working MariaDB dialect, migrations, SQL queue, polling bus, CI matrix, docs.

## Acceptance criteria

1. `./script/reconfigure.sh` choosing `mariadb` on a clean clone results in a migrated, seeded system; `./script/service.sh start` brings everything up; login, MFA, settings, files, email, jobs and inbox work.
2. `pnpm test` and `pnpm test:isolation` pass with `DB_DRIVER=mariadb`; CI runs both dialects.
3. `pnpm db:status` shows the same version number on a Postgres and a MariaDB installation created from the same commit.
4. Provisioning a managed tenant on MariaDB creates `mj_t_<slug>` with a restricted user; the isolation suite passes in multi mode on MariaDB.
5. Two workers on MariaDB share the SQL queue without double processing, and the scheduler under the `LockProvider` lock runs each due cron once per schedule (one `cron_runs` row per tenant and occurrence); a routine creates its `tasks` row at the scheduled time.

## Out of scope

MySQL 8 certification (should work, not tested), Galera-specific behaviour, cross-dialect migration of an existing installation.

## Spec refs

§5.3, §5.7, §6.5, §7.1, §7.2, §8, §12.1, §12.5, §12.6, §18.5.
