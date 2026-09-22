# Stage 9 — Observability and hardening

## Goal

Logs already written to files are shipped to Loki and visible in Grafana with base dashboards, optional metrics and traces exist, the security controls of §14 are verified against the running system, and deployment is documented for both topologies.

## Scope

Compose `observability` profile, dashboards, metrics endpoint, optional OpenTelemetry, security review with fixes, load tests, deployment docs and images.

## Depends on

Stages 5 and 6. Can run in parallel with 7 and 8.

## Tasks

### Logs to Grafana (§17.4)
- [x] Compose services under profile `observability`: Loki, Grafana Alloy (tails `LOG_DIR/*.jsonl`, labels `service`, `env`, `level`, `stream`; JSON pipeline promotes `tenantId`, `requestId`, `code`, `event`, `route`, `taskKey`, `cron`, `durationMs` to structured metadata — the real field name is `tenantId`, not `tenant`; `performance.jsonl` labelled `stream=performance`), Grafana with provisioned Loki datasource; `SERVICES_OBSERVABILITY_ENABLED` and `SERVICES_GRAFANA_PORT` already wired in the generator (verified, no change needed). **Manually verified with Docker** (a machine with Docker became available); this surfaced and fixed four real bugs the "no Docker" note above could not catch: (1) `script/service.sh`'s `infra_services()` never actually added `loki`/`alloy`/`prometheus`/`grafana` to the compose service list despite the comment saying it would — `service.sh start/stop/status` silently never touched the observability containers; (2) `infra/docker-compose.yml` bind-mounted the dashboards JSON dir nested inside the already read-only `provisioning:ro` mount, which Docker Desktop cannot create a mountpoint inside — grafana failed to start; moved it to a sibling mount (`/etc/grafana/dashboards-json`) and updated `dashboards.yaml`'s `path`; (3) alloy's healthcheck used `wget`, which the Ubuntu-based alloy image doesn't ship — replaced with a bash `/dev/tcp` probe; (4) the big one: `infra/observability/alloy/config.alloy` tailed exact file names (`api.jsonl`, `error.jsonl`, …) but pino-roll always writes `<name>.<n>.jsonl` (see `logger.ts`), so alloy matched zero files and shipped nothing, ever — fixed the `path_targets` globs to `<name>.*.jsonl`. Confirmed end to end: induced a real tenant-scoped 500 (stopped Postgres mid-request), watched it land in Loki within ~4s of being written, well under the 30s acceptance bound.
- [x] Dashboards provisioned as JSON: "Errors by tenant and code", "Request latency and status by route", "Jobs: failures and durations", "Auth: failed logins and lockouts", "Performance: slow queries, requests, jobs, AI tokens" (from `performance.jsonl`, §17.5). Manually verified: the "Errors by tenant and code" panel queries were run directly against Loki with the induced error above and returned it, both by `code` and by `tenant_id`.
- [x] `docs/runbooks/logs-and-grafana.md` including production shipping options (files vs stdout).

### Metrics and traces
- [x] `GET /metrics` (Prometheus format, behind the bearer token `LOG_METRICS_TOKEN` of §5.3; empty disables the route) with HTTP, DB pool, job and store metrics; Prometheus + datasource in the observability profile. Manually verified: 401 without the token, Prometheus text with `http_requests_total` labelled by route/status with it.
- [x] Optional OpenTelemetry tracing (`LOG_OTEL_EXPORTER_URL` of §5.3, empty = off) for HTTP, DB and jobs with `tenantId` and `requestId` attributes. DB spans carry `tenantId` only (§17.4's pre-existing `QueryEvent` limitation). Manually verified against a throwaway local OTLP collector (debug exporter): the `HTTP GET /v1/users` span carried `http.route`, `http.method`, `http.status_code`, `requestId` and `tenantId`; `db.query` spans carried `db.pool`. Reverted `LOG_OTEL_EXPORTER_URL` to empty afterwards (no collector ships with this checkout).

### Security review (§14)
- [x] Verify headers/CSP/HSTS per topology with an automated check against a running instance. Covered by the existing header assertions plus new CORS/CSRF coverage in `server.test.ts` (in-process Fastify instance via `app.inject`, the convention used by every other test in this suite).
- [x] CSRF test matrix: missing header, wrong origin, cross-site form post, subdomain to subdomain. `server.test.ts`'s `CSRF matrix` block; closed a real gap by adding `Origin`/`Sec-Fetch-Site` checks to `security.ts` (previously only `X-Requested-With` was checked).
- [x] Session tests: fixation, regeneration, revoke-all, cookie attributes per HTTPS/dev. New `cookies.test.ts` plus a fixation case added to `auth.test.ts`; regeneration/revoke-all were already covered pre-existing.
- [x] Upload abuse tests: polyglot files, zip bombs (size caps), SVG with script, path traversal keys. New `upload abuse` block in `files.test.ts`; no production gap found (see `docs/security-review.md`).
- [x] SSRF tests on every user-supplied URL path (link posts, media URLs, SMTP host validation at config time, storage endpoint validation). Closed a real gap: `email.smtp.host` drove a raw TCP connection outside `safeFetch`'s reach and had no validation; fixed in `settings/service.ts` (§14.5).
- [x] Secret leakage scan of logs and API responses using canary values. No code gap: API keys, MFA/TOTP (incl. `manualKey`/recovery codes) and OAuth channel tokens each already scope their one-time reveal correctly. New `secret-leakage.test.ts` adds value-level canary scanning across response bodies and logs, complementing `redact.ts`'s name-based masking (see `docs/security-review.md` §6).
- [x] Dependency audit gate in CI at `high`; SBOM generated on build. The audit gate
  (`pnpm audit --audit-level high`) already existed; added a parallel `sbom` CI job (Syft via
  `anchore/sbom-action`, CycloneDX JSON build artifact) — see `docs/security-review.md` §7.
- [x] Encryption key rotation as the platform task type `crypto.rotate` declared with `defineTask({ permission: 'platform.settings.write', schedulable: false, sideEffects: true })` (§12.6), run from the platform panel under step-up with progress per table; `docs/runbooks/rotate-encryption-keys.md`; `encryption_keys` metadata maintained. Runs from the existing generic Tasks tab (no dedicated UI needed — task types are driven by the `/v1/task-types` registry); see `docs/security-review.md` §8.
- [x] Rate-limit review: every `/auth/*` and webhook route has an explicit limit; limits documented in §12.4 match code. Found and fixed a real bug: `rate-limit.ts`'s `Store.child()` read route info from the wrong property, so per-route overrides silently shared one counter instead of independent budgets; spec §12.4 rewritten to match code; see `docs/security-review.md` §9.

### Load and resilience
- [x] k6 scripts for login, list endpoints, inbox read, webhook ingestion; baseline numbers recorded in `docs/perf.md` for `sql` and `redis` backends, together with the `perf.*` thresholds of §17.5, how to tune them per installation and how to read the performance dashboard. All four scripts run against the live dev stack (`k6/*.js`, via the `grafana/k6` Docker image since this environment has Docker but not a local k6 binary). Found and fixed a real k6-specific gotcha along the way: k6 only auto-attaches `Set-Cookie` to the very next request, not to the rest of the VU's life, so a naive "log in once per VU" pattern silently drops the session after the first iteration — fixed by obtaining the VU's cookie jar once (`http.cookieJar()`, must be called inside the VU context) and passing it explicitly on every request (`k6/lib/config.js`'s `vuJar()`).
- [ ] Chaos checks: replica down (reads degrade to primary), Redis down after boot (behaviour documented and alerts logged), tenant DB down (only that tenant returns 503).

### Deployment (§8.5, §4.4)
- [ ] Dockerfiles for `api`/`worker` (same image, different command) and `panel` (static + nginx or Caddy), non-root, read-only FS, healthchecks; `--frozen-intrinsics` where compatible.
- [ ] `infra/caddy/` production configs for path and subdomain topologies with CSP for the panel; `docs/runbooks/first-deploy.md` production section including migration order, `db:migrate:tenants` batching, backups pointer.
- [ ] `docs/runbooks/enable-redis.md`.

## Deliverables

- Observability profile with dashboards, metrics, security verification suite, load baseline, production images and docs.

## Acceptance criteria

1. With `SERVICES_OBSERVABILITY_ENABLED=true`, an error induced in the API appears in Grafana's error dashboard filtered by tenant within 30 s.
2. `GET /metrics` without the token returns 401; with it returns Prometheus text including `http_requests_total` labelled by route and status.
3. The security verification suite passes; every finding raised during the review is either fixed or recorded in `docs/security-review.md` with a rationale.
4. Production images start with a read-only root filesystem, pass their healthchecks, and run migrations from an init container as documented.
5. k6 baseline documented; no endpoint exceeds the documented p95 by more than 20 % in CI smoke runs.
6. Key rotation re-encrypts every registered column and the old key can be removed afterwards without errors.

## Out of scope

Full SIEM integration, WAF, multi-region.

## Spec refs

§4.4, §5.3, §8.5, §12.4, §12.6, §14, §17, §17.5.
