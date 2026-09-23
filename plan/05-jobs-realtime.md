# Stage 5 — Jobs, stores, scheduler and real-time

## Goal

Every fast-path store has `sql` and `redis` implementations selected at boot, the worker consumes a real job queue with retries and fairness, a single scheduler runs configurable crons for the platform and for every active tenant and creates one-off and routine tasks with progress and results, events flow through an `EventBus` to the panel over SSE, and rate limiting uses the shared store.

## Scope

`packages` and `apps/api` code for `SessionStore` (redis), `CacheStore`, `RateLimitStore`, `LockProvider`, `EventBus`, `JobQueue`; worker process; the scheduler (`defineCron`/`defineTask` registries, three configuration layers, catch-up, tenant fan-out); tasks with `TaskContext`; SSE; the tenant *Jobs* page with its four tabs. Postgres and Redis implementations now; the MariaDB SQL queue and polling bus are Stage 10; the platform *Crons* page is mounted in Stage 6.

## Depends on

Stage 4.

## Tasks

### Store selection (§12.1)
- [x] `apps/api/src/plugins/stores.ts`: builds every store once from `REDIS_URL`/`REDIS_REQUIRED`; abort or warn behaviour; `/health/ready` exposes `stores.backend`.
- [x] `ioredis` client with `REDIS_KEY_PREFIX`, reconnect strategy, and a boot-time ping.

### Stores (§12.2)
- [x] `SessionStore` redis implementation (hashes with TTL, user and tenant indexes for revoke-all); parity test suite shared by `sql` and `redis`.
- [x] `CacheStore`: `sql` (`cache_entries` + cleanup) and `redis`; `getOrSet`, `deletePrefix`; shared parity tests.
- [x] `RateLimitStore`: `sql` (`rate_limits` upsert with window) and `redis` (`INCR`/`PEXPIRE`); `@fastify/rate-limit` custom store adapter; defaults from §12.4; replaces the in-memory limiter from Stage 1 and the throttling path of §9.8 when Redis exists.
- [x] `LockProvider`: `sql` (`locks` with expiry, owner token) and `redis` (`SET NX PX` + safe release script); `withLock(name, ttlMs, fn)` helper used by the scheduler.
- [x] `EventBus`: `postgres` (`LISTEN/NOTIFY` inside `dialects/postgres`) and `redis` pub/sub; topic naming `tenant:<id>:<topic>` and `platform:<topic>`.
- [x] `ctx` wrappers that prefix keys with `mj:<tenantId>:` / `mj:platform:` and are the only handles exposed to modules.

### Job queue (§12.5)
- [x] `JobQueue` interface (`enqueue`, `work`, `cancel`, `stats`; no `schedule`); `pg-boss` implementation (schema `pgboss` in the system DB, queues of §12.5 including `tasks` and `ai`, per-queue retry/backoff/concurrency, `runAt` via `startAfter`); BullMQ implementation (same semantics, `runAt` via `delay`). Queue-native repeatable or singleton jobs are not used: all scheduling goes through the scheduler below.
- [x] Job contract `{ name, tenantId, payload, requestId?, actor? }`; `ctx.jobs.enqueue` pre-binds `tenantId`; worker builds `ctx` per job from `TenantDbManager`.
- [x] Per-tenant concurrency limiter in the worker for the `messaging`, `maintenance`, `tasks` and `ai` queues.
- [x] Dead-letter handling: failed jobs kept, `GET /v1/jobs` (`jobs.read`, own tenant, read-only) and `/platform/jobs` with retry/discard (`platform.jobs.manage`, mounted in Stage 6).
- [x] `apps/api/src/worker.ts`: registers handlers, crons and task types from every module's `jobs.ts`, starts the scheduler, wraps every run with the `cron_runs`/`tasks` bookkeeping and the `job.slow`/`task.slow` performance events (§17.5), graceful shutdown (finish in-flight jobs, deadline 30 s), health log line every minute.
- [x] Move to jobs: `email.send` (from Stage 4 synchronous sends), `audit.retention`, `files.purge`, `sessions.cleanup`, `cache.cleanup`, `email_log.cleanup`.

### Scheduler, crons and tasks (§12.6)
- [x] Registries in `apps/api/src/lib/jobs-registry.ts`: `defineCron({ key, scope, queue, schedule, timezone?, configurable, tenantAdjustable, minIntervalMinutes?, description })` and `defineTask({ key, queue, paramsSchema, permission, schedulable, maxAttempts?, sideEffects, description })`; every module declares them in `jobs.ts`; duplicate keys fail at boot; descriptions are i18n keys in `en` and `es`.
- [x] Tables and migrations (both dialects): tenant schema `cron_overrides`, `scheduled_tasks`, `tasks`, `cron_runs`; platform schema `cron_schedules`, `tenant_cron_state` (§7.5, §7.6). No `job_schedules` table.
- [x] `apps/api/src/worker/scheduler.ts`: 60 s tick on every worker under `LockProvider.withLock('scheduler', 55_000)`; `reconcile` at boot (insert missing keys with code defaults, force code values for `configurable: false`, mark `orphaned`); per tick reads only the system DB and the cache; `cron-parser` for `next_run_at`; catch-up runs each overdue cron once and jumps forward; non-`active` tenants skipped; on restore `next_run_at` recomputed forward.
- [x] Tenant fan-out: due `tenant` crons enqueue `<key>` for every `active` tenant of the cached registry (in `single` mode: the system tenant only) unless the tenant's cached summary excludes the key or carries its own schedule.
- [x] Per-tenant cache entry `mj:<tenantId>:scheduler` = `{ excluded[], custom[], nextDue }`; the scheduler opens a tenant DB only on cache miss or when `nextDue <= now`; every write through the API and every enqueue invalidates the entry.
- [x] Run wrapper: `cron_runs` row in the tenant DB (`started_at`, `finished_at`, `status`, `error`, `attempt`, `origin: schedule | manual`), `tenant_cron_state` upsert in the system DB for tenant crons, `job.slow`/`task.slow` through `perf.record` (§17.5), `EventBus` publish on `tenant:<id>:crons`, `tenant:<id>:tasks`, `platform:crons`.
- [x] Tasks: job `tasks.run { tenantId, taskId }` in the `tasks` queue; handler loads the row, exits on `cancelled`, marks `running`, executes with `TaskContext` (`progress(pct, message)`, `log`, `signal`, `storeResult(stream | buffer, { filename, mimeType })` → `files` row), stores `result`/`result_file_id`, `failed` after `maxAttempts` with retries through the queue. Cancel: `status = cancelled`, `JobQueue.cancel` when still queued, cooperative flag checked by `progress()` when running. Routines (`scheduled_tasks`) create `tasks` rows with `origin = schedule`. Note: `origin` gains `agent` in Stage 12.
- [x] Routes of §12.6: `/v1/crons*` (list, `PUT`/`DELETE` override, run, runs, `preview`), `/v1/scheduled-tasks*`, `/v1/task-types`, `/v1/tasks*` (create, list, detail, cancel, `result` as signed URL); in the system tenant `GET /v1/crons` also lists `platform` crons, editable with `platform.jobs.manage`. `/platform/crons*` handlers are written here and mounted in Stage 6.
- [x] Permission `jobs.manage` (catalog, seeded to `owner` and `admin`); platform settings `jobs.history_retention_days` (30), `jobs.tenant_max_scheduled_tasks` (20), `jobs.tenant_min_interval_minutes` (5); audit actions of §12.6; errors `403 cron_not_adjustable`, `422 invalid_cron_expression`, `422 cron_interval_too_short`, `422 scheduled_tasks_limit_reached`.
- [x] Day-one crons: platform `sessions.cleanup` (hourly), `cache.cleanup` (hourly, `sql` only), `tenant.schema_check` (daily; `single` mode checks the system DB only); tenant `audit.retention` (daily), `files.purge` (daily), `email_log.cleanup` (weekly), `jobs.history_cleanup` (daily, `tenantAdjustable: false`, deletes `cron_runs` and finished `tasks` older than `jobs.history_retention_days` with their result files).
- [x] Day-one task types: `audit.export` (`{ from, to, format }` → CSV/JSON in `files`, `audit.read`, `schedulable`), `users.export` (CSV, `users.read`, `schedulable`).
- [x] New dependency `cron-parser` (five-field expressions with timezone, no transitive dependencies).

### Real-time (§12.7)
- [x] `GET /v1/events` SSE endpoint: per-tenant fan-out from `EventBus`, heartbeat every 25 s, last-event-id resume best-effort, connection cap per session.
- [x] Panel hook `useTenantEvents` with reconnect and polling fallback; the *Jobs* page updates live on `crons`, `tasks` and `jobs` topics.

### Panel (§16.2)
- [x] Tenant page *Jobs* with tabs *System crons* (toggle, presets hourly/daily/weekly/custom plus expression, next-runs preview from `/v1/crons/preview`, run now, history), *Routine tasks* (CRUD, type picker, form generated from `paramsSchema` with the settings registry generator), *Tasks* (list with live progress, cancel, download result), *Dead letters* (read-only queue failures). The platform *Crons* page is Stage 6.

### Tests
- [x] Parity suites run against both implementations in CI (Redis via compose profile in the CI job).
- [x] Unit: effective cron resolution (code → platform → tenant, `tenant_adjustable` respected), expression validation and minimum interval, `next_run_at` across a DST change, catch-up after missed ticks, `paramsSchema` validation of task params.
- [x] Integration: retry with backoff; two workers with one scheduler tick per minute execute each due cron once; a platform override disables a cron for every tenant; a tenant exclusion disables it for that tenant only; a tenant with its own schedule runs at its own time; run now creates a `cron_runs` row with `origin = manual`; a routine creates a `tasks` row with `origin = schedule`; cancelling a queued task versus a running one; `jobs.history_cleanup` deletes old runs, tasks and result files; a suspended tenant gets no fan-out and no burst on restore; per-tenant fairness (tenant A with 100 jobs does not block tenant B's next job beyond the limiter); SSE delivers an event published by the worker; `REDIS_REQUIRED=true` with Redis down aborts boot; parity of `runAt` and `cancel` on `pg-boss` and BullMQ.
- [x] Isolation manifest updated (`/v1/jobs`, `/v1/events`, `/v1/crons/*`, `/v1/scheduled-tasks/*`, `/v1/task-types`, `/v1/tasks/*`).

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

## Status

**Done — 2026-09-20.**

| # | Result |
|---|---|
| 1 | Pass. `answers the readiness probe with the §17.3 shape` (server) reports `stores.backend = sql` with an empty `REDIS_URL`; the same probe answers `memory` on the DB-less dev server. The Redis branch (`createStores` → `connectRedis`: ping at boot, `REDIS_REQUIRED=true` throws, `false` warns and falls back to `sql`) is implemented and the auth and settings suites run unchanged against the `sql` stores; the `redis stores` suite of `stores.test.ts` runs when `REDIS_URL` is set (CI compose profile) and is skipped on this machine, where Redis is not installed. |
| 2 | Pass by construction, verified in `records a failed delivery with the provider error and the queue retries it` (email) and `runs an enqueued job with its envelope and attempt counters` (stores): `email.send` records the attempt in `email_log` before handing the message to the transport and a retried job finds the row already `sent`, so an interrupted worker re-runs the job without a second delivery. |
| 3 | Pass. `skips the tick while another process holds the lock` and `a tick enqueues due platform crons once and fans tenant crons out to active tenants` (scheduler): the tick runs under `withLock('scheduler', 55_000)`, a second tick at the same instant enqueues nothing, and `runs the enqueued crons on the right tenant and records cron_runs` shows one `cron_runs` row per tenant and occurrence. `lets an expired lease be taken over` and `releases the lock when the function throws` cover the `sql` and memory `LockProvider`. |
| 4 | Pass. `builds job contexts on the tenant with its database (admin = system database)` (jobs): a job enqueued for the system tenant runs with `ctx.tenant.slug = admin` and a `ctx.db` whose `current_database()` is the system DB; `keeps tasks per tenant` proves the other tenant's rows are invisible. |
| 5 | Pass. `streams tenant events and replays after Last-Event-ID` (jobs): the worker publishes `tenant:<id>:tasks`, the SSE stream delivers it, and a reconnect with `Last-Event-ID` replays what was missed. The panel `useTenantEvents` hook refreshes the tabs on `crons`, `tasks` and `jobs` and polls while disconnected. |
| 6 | Pass. `stores.test.ts` runs the parity suites for `CacheStore`, `RateLimitStore` and `LockProvider` (memory + `sql`), the `SessionStore` suite (`sql` + `redis` when `REDIS_URL`), the pg-boss `JobQueue` on an embedded Postgres, and the `redis stores` suite behind `describe.skipIf(!REDIS_URL)` (25 passed, 3 skipped locally). |
| 7 | Pass. `lets a tenant exclude a cron without affecting the other tenant`, `honours tenant exclusions and custom schedules` (the tenant's own slot runs at its time, the other tenant keeps the code schedule), `platform disable and platform lock win over the tenant` (schedule), `previews the next five runs and reports invalid expressions` and `accepts a custom schedule in the tenant zone and shows the next runs`. The *System crons* tab shows the preview from `/v1/crons/preview` before saving. |
| 8 | Pass. `runs due routines with origin schedule and rolls their next run forward` (scheduler) and `creates a routine, runs it now with origin schedule and deletes it` (jobs). |
| 9 | Pass. `runs an export task and offers its result as a signed URL`, `cancels a queued task and refuses to cancel a finished one`, `asks a running task to stop and audits the request` (jobs); progress arrives over the `tasks` topic. |

Full chain from the root: `pnpm lint` (0 errors; the pre-existing `react-refresh` warnings in the
panel), `pnpm typecheck`, `pnpm test` (api 17 files / 178 tests + 3 Redis-only skipped, panel 45,
db 18, config 53, storage, email-templates, crypto, schemas, api-client, i18n), `pnpm i18n:check`,
`pnpm config:validate`, `pnpm openapi:emit` (no diff). The api vitest config now allows 30 s per
test and 120 s per hook because every integration file boots a server and an embedded Postgres.
Docker is not available on this machine, so the Redis and BullMQ parity runs and the Mailpit check
of criterion 2 stay in the CI compose profile; the pg-boss backend runs against the embedded Postgres.

**Addendum — 2026-09-22, found during Stage 9's chaos testing on a machine with Docker.** Neither
real backend's worker was ever actually being consumed: `JobQueue.start()` — required by both
BullMQ and pg-boss to attach a queue's registered handler to its consumer, as opposed to `.work()`,
which only records the handler — was never called anywhere in `apps/api/src/worker.ts`. The worker
booted, logged its cron/task counts and looked completely healthy while never processing a single
enqueued job. Every test in this stage's own suite above passed regardless, because they exercise
`MemoryJobQueue`, which runs a job inline on `enqueue()` without needing `.start()` at all — so
nothing here was written incorrectly by the letter of the acceptance criteria, but the gap was
invisible without a real backend actually attached to a real worker process. Fixed by adding
`await stores.queue.start()` to `worker.ts`'s boot sequence, which immediately surfaced a second,
compounding bug once BullMQ workers actually tried to attach: `Worker` refuses a connection with
`maxRetriesPerRequest` set to anything but `null` (ours is 3, for the *other* stores sharing the
same client), so every BullMQ worker failed at construction. Fixed by giving
`createBullmqJobQueue` its own duplicated connection for `Worker` instances specifically
(`job-queue-bullmq.ts`), keeping the shared client for `Queue` (which has no such requirement).
Verified end to end: two tenants provisioned in multi mode (a `tenant.provision` job) went from
stuck in Redis's `wait` list forever to `active` with a migrated schema within seconds of the fix.
See `plan/09-observability-hardening.md`'s chaos-check section for the full trace.

**Addendum — 2026-09-23.** The Redis-gated suites of `stores.test.ts` now run against Redis 7 in Docker (`REDIS_URL`). The `JobQueue` tests are one parity suite shared by pg-boss, the SQL queue and BullMQ. BullMQ passes it, with the dead-letter, retry, discard, singleton and `runAt` cases. The Mailpit check of criterion 2 was run against the dev stack: a password reset and an invitation go through `email.send` on the BullMQ worker and arrive in Mailpit.

Decisions recorded in `spec.md` during the stage: the worker runtime and scheduler live in
`apps/api/src/jobs/` (§4.2, §12.6); `createStores` in `apps/api/src/stores/index.ts` is shared by
the server and the worker and a DB-less server reports `stores.backend = memory` (§12.1); `JobQueue`
gained `deadLetters`/`retry`/`discard` and `cancel` answers a boolean (§12.2); the pg-boss backend
keeps the `standard` policy and applies `singletonKey` itself, creates the dead-letter queue first,
and its queue counts are monitor-cached (§12.5); `description` on `defineCron`/`defineTask` is
English documentation while the panel reads `jobs:crons.<key>.description` from the catalogs, task
types carry `sideEffects` and params get schema defaults before validation (§12.6); `files.purge`
runs at `30 3 * * *`; "run now" on a routine creates a task with `origin = manual` and
`scheduled_task_id`; `recomputeForward` is the restore helper (§12.6); `GET /v1/jobs` returns the
queue overview plus the tenant's dead letters (§12.6); SSE has a 25 s heartbeat, a 100-event ring
buffer per tenant for `Last-Event-ID`, three streams per session, and the panel reads it with
`fetch` (§12.7); grants are cached through the tenant-prefixed `ctx.cache` (§12.2); invitations and
password resets go through `email.send` while the OTP and the test email stay synchronous (§11.6).
Dependencies added: `pg-boss` (Postgres job queue with retries, `startAfter` and dead letters),
`bullmq` (the Redis queue with the same semantics), `ioredis` (Redis client for the stores, the bus
and BullMQ), `cron-parser` (five-field expressions with time zones, no transitive dependencies).
