# Logs and Grafana

Every process writes JSONL log files under `LOG_DIR` (`apps/api/src/logging/logger.ts`): one file
per service (`api.jsonl`, `worker.jsonl`, `panel.jsonl`, `script.jsonl`), a shared `error.jsonl`
for every `error`-level line across services, and `performance.jsonl` for threshold breaches
recorded by `perf.record` (spec §17.5). This runbook covers shipping them to Grafana through Loki
in development, and the options for production.

> **Status: verified.** Run end to end with Docker: `docker compose up` brought up
> loki/alloy/prometheus/grafana healthy, and an induced error (a 500 from a stopped database)
> appeared in Loki within seconds. That run caught and fixed four bugs the original
> review-without-Docker pass could not: `script/service.sh` never actually added the observability
> containers to its service list; the Grafana dashboards volume was nested inside an already
> read-only mount (Docker Desktop can't create a mountpoint there); alloy's healthcheck used
> `wget`, which its image doesn't ship; and, most importantly, `config.alloy` tailed exact file
> names while pino-roll always writes `<name>.<n>.jsonl` — the whole pipeline was shipping nothing.
> All fixed; see `plan/09-observability-hardening.md` for the detail.

## Enable it locally

1. Set in `mjolnir.config`:

   ```
   SERVICES_OBSERVABILITY_ENABLED=true
   SERVICES_GRAFANA_PORT=3001
   ```

2. Run `./script/reconfigure.sh`, then `./script/service.sh start`. This adds `observability` to
   `COMPOSE_PROFILES` (already wired in `packages/config/src/generate.ts`) and brings up `loki`,
   `alloy` and `grafana`.
3. Open Grafana at `http://localhost:${SERVICES_GRAFANA_PORT}` (anonymous Viewer access is on by
   default for local convenience; sign in as `admin`/`admin` — Grafana forces a password change on
   first admin login — to edit dashboards or datasources).

## How it's wired

- `infra/observability/loki/config.yaml` — single-binary Loki, filesystem storage under
  `${SERVICES_DATA_DIR_ABS}/observability/loki`. Not tuned for production log volume.
- `infra/observability/alloy/config.alloy` — Grafana Alloy tails `${LOG_DIR_ABS}/*.jsonl` (mounted
  read-only at `/var/log/mjolnir`) and pushes to Loki. Each file gets a fixed `stream` label
  (`api`, `worker`, `panel`, `script`, `error`, `performance`) so `error.jsonl` and
  `performance.jsonl` — which mix entries from every service — stay filterable.
- Labels kept low-cardinality on purpose: `service`, `env`, `level`, `stream`. Everything else
  (`tenant_id`, `request_id`, `code`, `event`, `route`, `task_key`, `cron`, `duration_ms`, …) is
  promoted to **structured metadata** instead of a label, so it's filterable in LogQL
  (`| tenant_id = "…"`) without indexing on high-cardinality values.
- `infra/observability/grafana/provisioning/` — the Loki datasource (`uid: loki`) and the
  dashboard file provider; both load on Grafana boot, not through the UI, so they survive
  `docker compose down` and stay reviewable in git.
- `infra/observability/grafana/dashboards/*.json` — five provisioned dashboards:
  - **Errors by tenant and code** — `error.jsonl`, grouped by `code` and `tenant_id`.
  - **Request latency and status by route** — every `request completed` line from
    `request-log.ts`, not just the threshold-gated ones, so it reflects real traffic.
  - **Jobs: failures and durations** — `cron run finished`/`task finished` outcomes from
    `jobs/runtime.ts`, grouped by `cron`/`task_key`.
  - **Auth: failed logins and lockouts** — `auth/service.ts` always returns
    `code=invalid_credentials` for both a wrong password and a locked subject (no user
    enumeration); the two are told apart by the log `msg`, not the response.
  - **Performance: slow queries, requests, jobs, AI tokens** — `performance.jsonl` only, i.e. only
    events that crossed a `perf.*` threshold. Absence of a line means "under threshold", not "no
    activity".

## Verifying

Once the stack is up:

1. Cause a few log lines (log in with a wrong password, hit a route that 404s, let a cron run).
2. In Grafana, *Explore* → Loki → `{stream="api"}` and confirm lines arrive within a few seconds.
3. Open each of the five dashboards and confirm at least one panel has data for the events you
   triggered. If a panel stays empty, check the LogQL query against `{stream="…"} | json` in
   Explore first — most likely cause is a JSON field that doesn't exist on that log line (not
   every `msg` carries every field).

## Production

Files on disk work for a single host but don't fit multi-instance API/worker deployments well.
Two options, in order of preference:

- **Keep files, ship them off-host.** Point Alloy (or Promtail) at the same `LOG_DIR` from a
  sidecar or a host-level agent, same pipeline as above. Works for any topology where each
  instance's `LOG_DIR` is reachable by the log shipper (a shared volume, a DaemonSet, etc.).
- **Log to stdout instead of files**, and let the platform's log collector (e.g. the container
  runtime's driver, or a managed logging product) forward JSON lines to Loki or an equivalent.
  `LOG_PRETTY=false` and routing `stdout` through a collector that preserves JSON structure is
  enough; no application change is needed since every logger already emits structured JSON when
  `LOG_PRETTY=false`.

Either way, `LOG_METRICS_TOKEN` and CSRF/session secrets must never end up as a log field — see
`apps/api/src/logging/redact.ts` (`SECRET_KEY` regex) and the secret leakage scan in
`docs/security-review.md`. In production, disable Grafana anonymous access
(`GF_AUTH_ANONYMOUS_ENABLED=false`) and set `GF_SECURITY_ADMIN_PASSWORD` from a secret, not the
default used in this compose file.
