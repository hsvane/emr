# Performance: thresholds, load baseline, dashboard

## Thresholds (spec §17.5)

Everything is measured on every request/query/job/call; a line is written to
`LOG_DIR/performance.jsonl` only when the relevant threshold is exceeded, so normal operation
costs nothing beyond an in-memory comparison. Thresholds are platform settings (group
`performance`, `platform.settings.write`): change them from the panel (system tenant's
*Settings*) or `PATCH /v1/settings` without a restart — every process picks up the change within
60s, or immediately once the `EventBus` forwards the `platform:settings` event (Stage 5+).

| Setting | Default | Event | Emitted by |
|---|---|---|---|
| `perf.slow_query_ms` | 500 | `db.slow_query` | `DbRouter`'s `onQuery` hook, every dialect |
| `perf.slow_request_ms` | 2000 | `http.slow_request` | Fastify `onResponse` hook |
| `perf.slow_job_ms` | 60000 | `job.slow`, `task.slow` | worker run wrapper |
| `perf.slow_page_ms` | 3000 | `panel.slow_page` | `POST /v1/client-perf` |
| `perf.slow_outbound_ms` | 5000 | `outbound.slow` | `safeFetch` |
| `perf.ai_slow_ms` | 20000 | `ai.slow` | AI runner |
| `perf.ai_max_tokens` | 8000 | `ai.high_tokens` | AI runner |

### Tuning per installation

- **Lower a threshold** to catch regressions earlier on a fast, lightly loaded instance (e.g.
  `perf.slow_query_ms` down to 200 on a single-tenant install with a local database).
- **Raise a threshold** where the baseline below doesn't match your hardware or network (a
  read replica across regions will naturally cross `perf.slow_query_ms` more often; a shared
  runner under CI load will cross `perf.slow_request_ms`).
- Changing a threshold doesn't change behavior, only which requests/queries/jobs get logged and
  therefore show up on the dashboard below — there's no risk in experimenting.
- `perf.ai_max_tokens` and `perf.ai_slow_ms` are the two to revisit per AI provider/model: a
  larger context window model will legitimately run longer and use more tokens per call.

## Reading the performance dashboard

Grafana → **Cleft Care EMR** folder → **Performance: slow queries, requests, jobs, AI tokens**
(`infra/observability/grafana/dashboards/performance.json`, provisioned automatically when
`SERVICES_OBSERVABILITY_ENABLED=true`).

- The dashboard only ever shows *threshold breaches*, not overall traffic — compare it against
  the **Request latency and status by route** dashboard (which reflects every request) to tell
  "nothing is slow" from "nothing is happening."
- Panels are grouped by `event` (`db.slow_query`, `http.slow_request`, …); each event's own panel
  breaks down by the field that matters for it (`route` for HTTP, `sql` for DB, `taskKey`/`cron`
  for jobs, `provider`/`model` for AI).
- A spike right after a deploy usually means a cold cache or connection pool, not a regression —
  check whether it settles within a few minutes before treating it as one.
- `tenant_id` is available as structured metadata on every panel's underlying log line even where
  not shown by default, so any panel can be filtered to one tenant in Explore.

## Load baseline (k6)

Scripts live in `k6/`: `login.js`, `list-endpoints.js`, `inbox-read.js`, `webhook-ingestion.js`.
Each is self-contained and reads its target/credentials from the environment:

```
k6 run -e BASE_URL=http://127.0.0.1:3000 -e K6_EMAIL=owner@example.com \
  -e K6_PASSWORD=<seeded password> k6/list-endpoints.js
```

Or, without installing k6 locally, via Docker:

```
docker run --rm -v "$(pwd)/k6:/scripts:ro" --add-host=host.docker.internal:host-gateway \
  -e BASE_URL=http://host.docker.internal:3000 -e K6_EMAIL=owner@example.com \
  -e K6_PASSWORD=<seeded password> grafana/k6 run /scripts/list-endpoints.js
```

`webhook-ingestion.js` needs `K6_META_APP_SECRET` (the value of the platform setting
`platform.meta.app_secret`, *Settings › Messaging* of the system tenant) and `platform.meta.enabled`
on with an app id and secret set — the webhook routes answer 404 otherwise (checked per request,
see `apps/api/src/modules/integrations/routes.ts`). This script 404s against a checkout with Meta
disabled by default. `login.js` self-limits its rate to stay under the `auth` rate-limit class
(60/minute per IP, spec §12.4) — see the comment in that file before raising it.

### Baseline numbers

Measured on a single Windows 11 developer laptop (not a production reference), Postgres and
Redis in Docker, api/worker/panel run directly on the host via `./script/service.sh`, one seeded
user (so every VU authenticates as the same account — see "Limitations" below). Treat these as a
sanity check that the pipeline works and a rough order of magnitude, not an SLA.

| Script | Backend | VUs / rate | p95 | Notes |
|---|---|---|---|---|
| `login.js` | `redis` | 1 VU, ~1/s | 243ms | Argon2id (§14.3) dominates; near-identical cost regardless of session backend |
| `login.js` | `sql` | 1 VU, ~1/s | 1.32s | small sample (16 requests); high variance, see "Limitations" |
| `list-endpoints.js` (`GET /v1/users`) | `redis` | 20 VUs | 16ms | |
| `list-endpoints.js` (`GET /v1/users`) | `sql` | 20 VUs | 20ms | session lookup hits Postgres instead of Redis on every request |
| `inbox-read.js` (`GET /v1/inbox`) | `redis` | 15 VUs | 14ms | empty inbox on a fresh checkout; seed conversations to measure the detail path too |
| `webhook-ingestion.js` (`POST /webhooks/meta`) | n/a (no session) | 5 VUs | 12ms | unrouted external id, so this measures signature verification + routing lookup, not message processing |

None of the runs above exceeded `perf.slow_request_ms` (2000ms default) even at p95, so none of
them produced a `performance.jsonl` line — expected for a lightly loaded dev machine.

### Limitations of this baseline

- **One seeded user.** Every VU in `login.js`/`list-endpoints.js`/`inbox-read.js` authenticates
  as the same account. That's enough to validate the pipeline and get a rough number, but it
  doesn't exercise per-user/per-tenant fan-out or the `default` rate-limit class's per-principal
  keying. A representative load test needs one login identity per VU — seed a batch of users
  first (`pnpm --filter @mjolnir/db seed` only creates one owner).
- **Single machine, single instance.** No read replica, no multiple API instances behind a load
  balancer, no real network latency between components.
- **Small sample sizes** (tens of seconds, tens to low thousands of requests) — enough to sanity
  check the pipeline and order of magnitude, not to make a capacity claim. Re-run for several
  minutes per scenario before using these numbers to size real infrastructure.
- Re-run this table after any change to the auth path, the session store, or the DB layer, and
  after upgrading Node/Postgres/Redis versions, since Argon2id and connection-pool behavior are
  usually the dominant cost.

## CI smoke runs

Acceptance criterion (plan Stage 9, item 5): no endpoint should exceed its documented p95 by more
than 20% in a CI smoke run. Given the "Limitations" above, treat the numbers in this table as the
baseline to diff against on the *same* CI runner over time, not as an absolute target — CI runners
vary enough in raw CPU that comparing across different runner classes isn't meaningful.
