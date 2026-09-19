# Stage 5 — Jobs, stores, scheduler and real-time

## Goal

Every fast-path store has `sql` and `redis` implementations selected at boot, the worker consumes a real job queue with retries and fairness, a single scheduler runs configurable crons for the platform and for every active tenant and creates one-off and routine tasks with progress and results, events flow through an `EventBus` to the panel over SSE, and rate limiting uses the shared store.

## Scope

`packages` and `apps/api` code for `SessionStore` (redis), `CacheStore`, `RateLimitStore`, `LockProvider`, `EventBus`, `JobQueue`; worker process; the scheduler (`defineCron`/`defineTask` registries, three configuration layers, catch-up, tenant fan-out); tasks with `TaskContext`; SSE; the tenant *Jobs* page with its four tabs. Postgres and Redis implementations now; the MariaDB SQL queue and polling bus are Stage 10; the platform *Crons* page is mounted in Stage 6.

## Depends on

Stage 4.

## Tasks

### Store selection (§12.1)
- [ ] `apps/api/src/plugins/stores.ts`: builds every store once from `REDIS_URL`/`REDIS_REQUIRED`; abort or warn behaviour; `/health/ready` exposes `stores.backend`.
- [ ] `ioredis` client with `REDIS_KEY_PREFIX`, reconnect strategy, and a boot-time ping.

### Stores (§12.2)
- [ ] `SessionStore` redis implementation (hashes with TTL, user and tenant indexes for revoke-all); parity test suite shared by `sql` and `redis`.
- [ ] `CacheStore`: `sql` (`cache_entries` + cleanup) and `redis`; `getOrSet`, `deletePrefix`; shared parity tests.
- [ ] `RateLimitStore`: `sql` (`rate_limits` upsert with window) and `redis` (`INCR`/`PEXPIRE`); `@fastify/rate-limit` custom store adapter; defaults from §12.4; replaces the in-memory limiter from Stage 1 and the throttling path of §9.8 when Redis exists.
- [ ] `LockProvider`: `sql` (`locks` with expiry, owner token) and `redis` (`SET NX PX` + safe release script); `withLock(name, ttlMs, fn)` helper used by the scheduler.
- [ ] `EventBus`: `postgres` (`LISTEN/NOTIFY` inside `dialects/postgres`) and `redis` pub/sub; topic naming `tenant:<id>:<topic>` and `platform:<topic>`.
- [ ] `ctx` wrappers that prefix keys with `mj:<tenantId>:` / `mj:platform:` and are the only handles exposed to modules.

### Job queue (§12.5)
- [ ] `JobQueue` interface (`enqueue`, `work`, `cancel`, `stats`; no `schedule`); `pg-boss` implementation (schema `pgboss` in the system DB, queues of §12.5 including `tasks` and `ai`, per-queue retry/backoff/concurrency, `runAt` via `startAfter`); BullMQ implementation (same semantics, `runAt` via `delay`). Queue-native repeatable or singleton jobs are not used: all scheduling goes through the scheduler below.
- [ ] Job contract `{ name, tenantId, payload, requestId?, actor? }`; `ctx.jobs.enqueue` pre-binds `tenantId`; worker builds `ctx` per job from `TenantDbManager`.
- [ ] Per-tenant concurrency limiter in the worker for the `messaging`, `maintenance`, `tasks` and `ai` queues.
- [ ] Dead-letter handling: failed jobs kept, `GET /v1/jobs` (`jobs.read`, own tenant, read-only) and `/platform/jobs` with retry/discard (`platform.jobs.manage`, mounted in Stage 6).
- [ ] `apps/api/src/worker.ts`: registers handlers, crons and task types from every module's `jobs.ts`, starts the scheduler, wraps every run with the `cron_runs`/`tasks` bookkeeping and the `job.slow`/`task.slow` performance events (§17.5), graceful shutdown (finish in-flight jobs, deadline 30 s), health log line every minute.
- [ ] Move to jobs: `email.send` (from Stage 4 synchronous sends), `audit.retention`, `files.purge`, `sessions.cleanup`, `cache.cleanup`, `email_log.cleanup`.

### Scheduler, crons and tasks (§12.6)
- [ ] Registries in `apps/api/src/lib/jobs-registry.ts`: `defineCron({ key, scope, queue, schedule, timezone?, configurable, tenantAdjustable, minIntervalMinutes?, description })` and `defineTask({ key, queue, paramsSchema, permission, schedulable, maxAttempts?, sideEffects, description })`; every module declares them in `jobs.ts`; duplicate keys fail at boot; descriptions are i18n keys in `en` and `es`.
- [ ] Tables and migrations (both dialects): tenant schema `cron_overrides`, `scheduled_tasks`, `tasks`, `cron_runs`; platform schema `cron_schedules`, `tenant_cron_state` (§7.5, §7.6). No `job_schedules` table.
- [ ] `apps/api/src/worker/scheduler.ts`: 60 s tick on every worker under `LockProvider.withLock('scheduler', 55_000)`; `reconcile` at boot (insert missing keys with code defaults, force code values for `configurable: false`, mark `orphaned`); per tick reads only the system DB and the cache; `cron-parser` for `next_run_at`; catch-up runs each overdue cron once and jumps forward; non-`active` tenants skipped; on restore `next_run_at` recomputed forward.
- [ ] Tenant fan-out: due `tenant` crons enqueue `<key>` for every `active` tenant of the cached registry (in `single` mode: the system tenant only) unless the tenant's cached summary excludes the key or carries its own schedule.
- [ ] Per-tenant cache entry `mj:<tenantId>:scheduler` = `{ excluded[], custom[], nextDue }`; the scheduler opens a tenant DB only on cache miss or when `nextDue <= now`; every write through the API and every enqueue invalidates the entry.
- [ ] Run wrapper: `cron_runs` row in the tenant DB (`started_at`, `finished_at`, `status`, `error`, `attempt`, `origin: schedule | manual`), `tenant_cron_state` upsert in the system DB for tenant crons, `job.slow`/`task.slow` through `perf.record` (§17.5), `EventBus` publish on `tenant:<id>:crons`, `tenant:<id>:tasks`, `platform:crons`.
- [ ] Tasks: job `tasks.run { tenantId, taskId }` in the `tasks` queue; handler loads the row, exits on `cancelled`, marks `running`, executes with `TaskContext` (`progress(pct, message)`, `log`, `signal`, `storeResult(stream | buffer, { filename, mimeType })` → `files` row), stores `result`/`result_file_id`, `failed` after `maxAttempts` with retries through the queue. Cancel: `status = cancelled`, `JobQueue.cancel` when still queued, cooperative flag checked by `progress()` when running. Routines (`scheduled_tasks`) create `tasks` rows with `origin = schedule`. Note: `origin` gains `agent` in Stage 12.
- [ ] Routes of §12.6: `/v1/crons*` (list, `PUT`/`DELETE` override, run, runs, `preview`), `/v1/scheduled-tasks*`, `/v1/task-types`, `/v1/tasks*` (create, list, detail, cancel, `result` as signed URL); in the system tenant `GET /v1/crons` also lists `platform` crons, editable with `platform.jobs.manage`. `/platform/crons*` handlers are written here and mounted in Stage 6.
- [ ] Permission `jobs.manage` (catalog, seeded to `owner` and `admin`); platform settings `jobs.history_retention_days` (30), `jobs.tenant_max_scheduled_tasks` (20), `jobs.tenant_min_interval_minutes` (5); audit actions of §12.6; errors `403 cron_not_adjustable`, `422 invalid_cron_expression`, `422 cron_interval_too_short`, `422 scheduled_tasks_limit_reached`.
- [ ] Day-one crons: platform `sessions.cleanup` (hourly), `cache.cleanup` (hourly, `sql` only), `tenant.schema_check` (daily; `single` mode checks the system DB only); tenant `audit.retention` (daily), `files.purge` (daily), `email_log.cleanup` (weekly), `jobs.history_cleanup` (daily, `tenantAdjustable: false`, deletes `cron_runs` and finished `tasks` older than `jobs.history_retention_days` with their result files).
- [ ] Day-one task types: `audit.export` (`{ from, to, format }` → CSV/JSON in `files`, `audit.read`, `schedulable`), `users.export` (CSV, `users.read`, `schedulable`).
- [ ] New dependency `cron-parser` (five-field expressions with timezone, no transitive dependencies).

### Real-time (§12.7)
- [ ] `GET /v1/events` SSE endpoint: per-tenant fan-out from `EventBus`, heartbeat every 25 s, last-event-id resume best-effort, connection cap per session.
- [ ] Panel hook `useTenantEvents` with reconnect and polling fallback; the *Jobs* page updates live on `crons`, `tasks` and `jobs` topics.

### Panel (§16.2)
- [ ] Tenant page *Jobs* with tabs *System crons* (toggle, presets hourly/daily/weekly/custom plus expression, next-runs preview from `/v1/crons/preview`, run now, history), *Routine tasks* (CRUD, type picker, form generated from `paramsSchema` with the settings registry generator), *Tasks* (list with live progress, cancel, download result), *Dead letters* (read-only queue failures). The platform *Crons* page is Stage 6.

### Tests
- [ ] Parity suites run against both implementations in CI (Redis via compose profile in the CI job).
- [ ] Unit: effective cron resolution (code → platform → tenant, `tenant_adjustable` respected), expression validation and minimum interval, `next_run_at` across a DST change, catch-up after missed ticks, `paramsSchema` validation of task params.
- [ ] Integration: retry with backoff; two workers with one scheduler tick per minute execute each due cron once; a platform override disables a cron for every tenant; a tenant exclusion disables it for that tenant only; a tenant with its own schedule runs at its own time; run now creates a `cron_runs` row with `origin = manual`; a routine creates a `tasks` row with `origin = schedule`; cancelling a queued task versus a running one; `jobs.history_cleanup` deletes old runs, tasks and result files; a suspended tenant gets no fan-out and no burst on restore; per-tenant fairness (tenant A with 100 jobs does not block tenant B's next job beyond the limiter); SSE delivers an event published by the worker; `REDIS_REQUIRED=true` with Redis down aborts boot; parity of `runAt` and `cancel` on `pg-boss` and BullMQ.
- [ ] Isolation manifest updated (`/v1/jobs`, `/v1/events`, `/v1/crons/*`, `/v1/scheduled-tasks/*`, `/v1/task-types`, `/v1/tasks/*`).

## Deliverables

- Six stores with two implementations each (MariaDB-specific ones excluded), worker with queue, scheduler and task runner, six new tables, `/v1/crons*`, `/v1/scheduled-tasks*`, `/v1/task-types`, `/v1/tasks*` routes, SSE, tenant *Jobs* page.

## Acceptance criteria

1. With `REDIS_URL` empty, `/health/ready` reports `stores.backend = sql`; with Redis enabled in `mjolnir.config` and reconfigured, it reports `redis`; every auth and settings test from Stages 3–4 passes in both configurations.
2. Killing the worker mid-job and restarting it completes the job exactly once from the perspective of side effects (email appears once in Mailpit).
3. Two workers running simultaneously execute each due cron once per schedule: one `cron_runs` row per tenant and occurrence, one tick holder per minute.
4. A job enqueued from the API for tenant `admin` runs with a `ctx` whose tenant is `admin` and whose `db` is the system DB.
5. Opening the jobs page and enqueueing a job from another browser updates the list without refresh.
6. `pnpm test` runs the parity suites for `sql` and `redis`.
7. From the *System crons* tab, disabling `files.purge` stops it for that tenant only (`cron_runs` of another tenant keep growing); a platform override disables it everywhere; changing the schedule to a custom expression shows the next five runs before saving and runs at the new time.
8. A routine created in *Routine tasks* with `audit.export` and a daily schedule creates a `tasks` row at its time with `origin = schedule`; run now creates one immediately.
9. A task started from *Tasks* shows live progress, can be cancelled while queued and while running, and a completed export offers a downloadable result through a signed URL.

## Out of scope

MariaDB queue and polling bus (Stage 10), platform *Crons* page and `/platform/crons*` mounting (Stage 6), AI task types and the `agent` origin (Stage 12), metrics (Stage 9).

## Spec refs

§12, §17.3, §17.5, §9.7, §9.8, §16.2, §16.3.
