# Enable Redis

Without Redis, sessions, cache, rate limiting, the event bus and the job queue all live in the
system database (`SqlSessionStore`, `SqlCacheStore`, …, spec §12.1-§12.2). Redis is optional and
replaces every one of them with a Redis-backed implementation — there is no partial adoption
(sessions in Redis but the queue in SQL, say): the backend is chosen once, for the whole process,
at boot.

## Enable it locally

1. Set in `mjolnir.config`:

   ```
   SERVICES_REDIS_ENABLED=true
   REDIS_URL=redis://127.0.0.1:6379
   ```

   `SERVICES_REDIS_ENABLED` adds the `redis` compose profile (docker-compose runs it);
   `REDIS_URL` is what actually selects the backend — the two are independent, so an external
   Redis works too (leave `SERVICES_REDIS_ENABLED=false` and just point `REDIS_URL` at it).

2. Run `./script/reconfigure.sh`, then `./script/service.sh restart`.
3. Confirm: `GET /health/ready` reports `"stores":{"backend":"redis"}` and a `redis` entry under
   `dependencies`.

## What moves to Redis

| Store | Redis implementation | SQL fallback |
|---|---|---|
| Sessions | key per session, TTL-based expiry | `sessions` table (system DB) |
| Cache | key per entry, TTL-based | a table with an indexed expiry column |
| Rate limiting | sliding window via `INCR`/`EXPIRE` | a table with per-key counters |
| Event bus | pub/sub on one channel | Postgres `LISTEN/NOTIFY` or MariaDB polling |
| Job queue | BullMQ | pg-boss (Postgres) or a polling SQL queue (MariaDB) |

## Redis going down after boot (chaos-tested, Stage 9)

Once a process has booted with `backend: 'redis'`, that choice is final for its lifetime — it
never falls back to SQL mid-flight, unlike the optional read-only replica
(`docs/runbooks/enable-readonly-replica.md`), which does. Redis is either present for the whole
process or the process is degraded. Tested by actually stopping the `redis` container while the
API and worker kept running:

- **Every `/v1/*`, `/auth/*` and `/platform/*` request starts failing** (500, `internal_error`)
  the moment its code path first touches Redis — settings/locale lookups, session reads, rate
  limiting. Each failure is logged to `error.jsonl` with a full stack trace identifying exactly
  which subsystem hit it (`cache-store.ts`, `rate-limit-store.ts`, `event-bus.ts`, …), so an
  operator can tell "Redis is down" from the logs alone, and each is tagged `requestId` for
  correlation. This is correct, expected behavior for an installation that chose Redis as a hard
  dependency, not something this starter tries to paper over.
- **`GET /health/ready` correctly reports the outage**: `"status":"fail"`, HTTP 503, with a
  `{"name":"redis","status":"fail","detail":"…"}` dependency entry — point your orchestrator's
  readiness probe at it. This did *not* work out of the box: the chaos test found two real bugs,
  both fixed in the same change as this runbook:
  1. `/health/ready` sat behind the global rate limiter like every other route, and the rate
     limiter's own store is Redis — so the health check crashed with a raw 500 instead of ever
     reaching its handler, precisely when it needed to report the outage. Health routes are now
     exempt from rate limiting (`apps/api/src/plugins/rate-limit.ts`'s `allowList`).
  2. `/health/ready` never checked Redis at all, so before the fix above even mattered it was
     still reporting `"status":"ok"` while every real request was already failing. It now pings
     `stores.redis` when the backend is `redis` (`apps/api/src/modules/health/routes.ts`).
  3. A related but separate bug in the same area: a boot-time check
     (`assertModeSwitchAllowed`) read through the optional DB replica instead of the primary, so
     a *database* replica being down at boot crashed the whole process outright — see
     `docs/runbooks/enable-readonly-replica.md`'s Caveats section.
- **No restart needed to recover.** `ioredis`'s default reconnect strategy retries with backoff
  indefinitely; once the `redis` container comes back, in-flight requests start succeeding again
  within the next reconnect attempt (typically under a second in this setup) and `/health/ready`
  returns to `"status":"ok"` on its own.
- **The worker behaves the same way** for anything that touches the BullMQ-backed queue: jobs
  already claimed keep running (no in-memory state depends on the connection once a job has
  started), but nothing new can be dequeued or enqueued until Redis is back, and each attempt logs
  the same kind of clear error.

## Production recommendations

- Treat `REDIS_URL` as a hard dependency once set: run Redis with Sentinel or a managed
  cluster with automatic failover, not a single instance, and alert on `/health/ready` returning
  503 with a `redis` entry.
- `REDIS_REQUIRED=true` makes the API and worker refuse to *start* when Redis is configured but
  unreachable, instead of quietly booting on the SQL fallback — set it once Redis is load-bearing
  in production, so a misconfiguration is a deploy failure, not a silent capability downgrade.
- `REDIS_KEY_PREFIX` namespaces every key; share one Redis instance across environments (never
  across tenants of the *same* installation — sessions and rate limits are already scoped
  correctly, but a shared instance is one more thing that can be misconfigured) only with
  different prefixes per environment.
