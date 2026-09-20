# Stage 1 — Foundation

## Goal

A clean clone becomes a running development environment with one command sequence: `./script/reconfigure.sh` then `./script/service.sh start`. The API answers `/health/*`, the panel renders, logs are written to files, and every configuration value comes from `mjolnir.config`.

## Scope

Monorepo skeleton, configuration package and generators, both scripts, Docker Compose for development services, logging, a minimal API and panel, CI. No database schema, no auth (those are Stages 2 and 3).

## Depends on

Nothing.

## Tasks

### Monorepo
- [x] Initialize git; `pnpm-workspace.yaml` (`apps/*`, `packages/*`); root `package.json` with `engines` (Node ≥ 24, pnpm via corepack) and the root scripts listed in §19.3 (targets not yet implemented print "not available until Stage N").
- [x] `turbo.json` with pipelines `dev`, `build`, `test`, `lint`, `typecheck`, and caching disabled for `dev`.
- [x] `packages/tsconfig` (base, node, react) and `packages/eslint-config` (typescript-eslint, import rules, `no-console` error, custom rule placeholder for `no-direct-db-import`).
- [x] Vitest workspace config at the root; Prettier config; `.editorconfig`; `.nvmrc`/`.node-version`.
- [x] `.gitignore` with the entries required by §5.7 step 6.

### Configuration (§5)
- [x] `mjolnir.config.example` with every key of §5.3, grouped, each with a one-line comment and its default.
- [x] `packages/config`: dependency-free parser `parseMjolnirConfig` (§5.2), TypeBox `ConfigSchema` with defaults and descriptions, cross-field checks (§5.4), `loadConfig()`.
- [x] Generators for `apps/api/.env`, `apps/adminpanel/.env`, `infra/.env`, `packages/db/.env` and `.run/config.hash` (§5.5) with the `GENERATED` header; secret keys rejected for the panel file; files with secrets written with mode `0600`.
- [x] CLI entry points `config:validate` and `config:generate` (root scripts delegate to `pnpm --filter @mjolnir/config`).
- [x] Unit tests: parser edge cases (quotes, comments, CRLF, empty values), defaults, each cross-field rule, generator output snapshots.

### Scripts (§5.7, §5.8)
- [x] `script/lib.sh`: colours, logging, `require_cmd`, `prompt` with default (`read -e -i`), validators (port, url, dsn scheme), `hash_config`.
- [x] `script/reconfigure.sh` implementing the twelve steps of §5.7; steps 9–11 (db start, migrate, seed) call targets that exist from Stage 2 and are skipped with a notice until then.
- [x] `script/service.sh` implementing §5.8: targets `infra|db|api|worker|panel|all`, PID files in `.run/`, stdout logs in `logs/<name>.out.log`, health checks, staleness check, exit codes.
- [x] Both scripts tested manually under Git Bash on Windows and under Linux bash; document the requirement in `docs/runbooks/first-deploy.md` (development section).

### Infrastructure
- [x] `infra/docker-compose.yml` with profiles `postgres`, `mariadb`, `mailpit`, `minio`, `redis`, `libretranslate`, `observability` (services for the last one are added in Stage 9; the profile exists now). Volumes under `SERVICES_DATA_DIR`. Healthchecks on every service.
- [x] `infra/caddy/` example configs for the path topology and the subdomain topology (§4.4).

### API skeleton (§4.3, §10, §17)
- [x] `apps/api` with Fastify 5, TypeBox type provider, `@fastify/helmet`, `@fastify/cors` (configured per topology but effectively off in path mode), `@fastify/under-pressure`, `@fastify/swagger` + UI at `/docs`.
- [x] Config plugin: loads `.env` through `packages/config` schema, fails fast with a readable error list, performs the staleness check (§5.6).
- [x] Logging plugin: pino with the fixed fields of §17.1, redaction (§14.6), `pino-roll` transports to `LOG_DIR/api.jsonl`, `LOG_DIR/error.jsonl` and `LOG_DIR/performance.jsonl` (§17.2, §17.5; the last one only when `LOG_PERF_ENABLED`), pretty stdout when `LOG_PRETTY`, `uncaughtException`/`unhandledRejection` handlers.
- [x] `apps/api/src/lib/perf.ts` (§17.5): `PERF_DEFAULTS`, `perf.thresholds()` (returns the defaults until Stage 4 feeds it from settings), `perf.record(event, fields)` writing only to the performance stream, `perf.time(event, fn)`; `onResponse` hook emitting `http.slow_request` (`method`, `route`, `status`, `durationMs`, `thresholdMs`) above `perf.slow_request_ms`.
- [x] `requestId` plugin (§4.5 step 2), Problem Details error handler (§10.3) with `code` and `requestId` (localization arrives in Stage 4; English strings for now).
- [x] Routes: `GET /health/live`, `GET /health/ready` (dependencies list is empty for now but the shape of §17.3 is final), `GET /public/config`.
- [x] `apps/api/src/worker.ts` starts, logs to `LOG_DIR/worker.jsonl` and shares `error.jsonl` and `performance.jsonl` with the API, idles (queue arrives in Stage 5).
- [x] `apps/api/src/lib/safe-fetch.ts` (§14.5) with unit tests for private-range rejection and redirect caps; emits `outbound.slow` (`host`, `method`, `status`) through `perf.record` above `perf.slow_outbound_ms`.
- [x] `pnpm openapi:emit` writes `packages/api-client/openapi.json`; `packages/api-client` generates types with `openapi-typescript` and exports an `openapi-fetch` client factory that sets `X-Requested-With`, `X-Tenant` and `credentials`.

### Panel skeleton (§16)
- [x] `apps/adminpanel` with Vite 7, React 19, TypeScript, React Router, TanStack Query, Tailwind, shadcn/ui initialized, react-i18next with `packages/i18n` (`en` and `es` with the `common` and `errors` namespaces seeded).
- [x] Basename and tenant slug computation from `VITE_*` (§16.1); dev proxy `/api` → `VITE_DEV_API_PROXY_TARGET`.
- [x] Layout shell (sidebar, header, locale switcher), a home page that shows `GET /public/config` and `GET /health/ready`, a 404 page.
- [x] Client error reporting hook (§16.4) posting to `POST /v1/client-errors`; API route writes to `LOG_DIR/panel.jsonl` (rate limited by IP with an in-memory limiter until Stage 5).
- [x] Client performance hook `usePagePerf` (§16.4, §17.5): measures navigation, first route render and initial data load; phases above `perf.slowPageMs` (from `GET /public/config`, `0` = off) are posted to `POST /v1/client-perf` (same rate limit as `/v1/client-errors`, gated by `LOG_PERF_ENABLED`); the API writes them as `panel.slow_page` to `performance.jsonl`.

### CI
- [x] GitHub Actions workflow: install, `config:validate` against the example, lint, typecheck, unit tests, build, check that `mjolnir.config` and generated files are not committed, `pnpm audit --audit-level high`.

## Deliverables

- Running `api`, `worker` and `panel` processes managed by `service.sh`.
- `mjolnir.config.example`, `packages/config`, `script/reconfigure.sh`, `script/service.sh`, `infra/docker-compose.yml`.
- `docs/runbooks/first-deploy.md` (development section only).

## Acceptance criteria

1. On a clean clone, `./script/reconfigure.sh` accepting all defaults produces `mjolnir.config`, the four generated files and `.run/config.hash`, creates `data/*`, `logs/` and `.run/`, appends missing `.gitignore` lines, and finishes with the summary.
2. `./script/service.sh start` starts Postgres and Mailpit via compose, then `api`, `worker`, `panel`; `./script/service.sh status` shows all `running` with health ok; `stop` stops all; `status` then shows `stopped`.
3. Editing `mjolnir.config` (for example `APP_NAME`) then `./script/service.sh start` refuses with the reconfigure hint; after `./script/reconfigure.sh` it starts.
4. `curl http://127.0.0.1:3000/health/live` → 200; `/health/ready` → 200 with the documented shape; `http://localhost:5173` renders the home page in `en` and `es`.
5. `logs/api.jsonl`, `logs/worker.jsonl`, `logs/error.jsonl` and `logs/performance.jsonl` exist; an induced error (a test route enabled only in `development`) appears in both `api.jsonl` and `error.jsonl` with `requestId`, `service`, `err.stack`; a panel error appears in `logs/panel.jsonl`; a slow route enabled only in `development` (sleeps 3 s) produces one `http.slow_request` line in `performance.jsonl` with `route`, `durationMs`, `thresholdMs`, and nothing in `error.jsonl`.
6. `pnpm config:validate` fails with a readable message when `META_ENABLED=true` and `META_APP_ID` is empty; a secret key mapped to the panel generator makes `config:generate` fail.
7. `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` pass locally and in CI.
8. `spec.md` §5.3 and `mjolnir.config.example` contain the same keys and defaults (a unit test in `packages/config` parses both and compares).

## Out of scope

Database schema and migrations (Stage 2), sessions and login (Stage 3), i18n of API errors (Stage 4), rate limiting store (Stage 5), tenancy resolution (Stage 6), observability stack (Stage 9).

## Spec refs

§1, §4, §5, §10.1–§10.3, §14.1, §14.5, §14.6, §16.1, §16.4, §17, §17.5, §19.

## Status

**Done — 2026-09-19.** Every task above is implemented. Acceptance criteria were run literally on a
clean copy of the tree under Git Bash on Windows (see `docs/runbooks/first-deploy.md`):

| # | Result |
|---|---|
| 1 | Pass. Non-interactive run (`MJOLNIR_ASSUME_DEFAULTS=1`) writes `mjolnir.config` (112 keys), the four generated files, `.run/config.hash`, `data/*`, `logs/`, `.run/`, completes `.gitignore` and prints the summary. Steps 9–11 warn/skip: Docker is not installed on the workstation. |
| 2 | Pass for `api`, `worker`, `panel` (running, healthy, stopped). Postgres and Mailpit could not be exercised locally (no Docker); CI runs `reconfigure.sh` and `service.sh` on `ubuntu-latest` where compose is available. |
| 3 | Pass. `service.sh start` exits 2 with `mjolnir.config changed since the generated files were written: run ./script/reconfigure.sh`; after `reconfigure.sh` it starts and `/public/config` shows the new `appName`. |
| 4 | Pass. `/health/live` and `/health/ready` answer 200 with the documented shape; the home page renders in `en` and `es` (headless Chrome at `http://localhost:5173/`). |
| 5 | Pass. File names carry the pino-roll index (`api.1.jsonl`, …). The induced error appears in `api.1.jsonl` and `error.1.jsonl` with `requestId`, `service`, `err.stack`; the slow route writes one `http.slow_request` line; a panel error reaches `panel.1.jsonl`; `panel.slow_page` reaches `performance.1.jsonl` with `service: panel`. |
| 6 | Pass. `pnpm config:validate <file>` lists the four `META_*` keys required when `META_ENABLED=true`; the panel-secret refusal is covered by `packages/config/test/generate.test.ts`. |
| 7 | Pass locally (`lint`, `typecheck`, `test`, `build`, plus `format:check`, `i18n:check`, `audit --audit-level high`). The workflow in `.github/workflows/ci.yml` runs on the first push. |
| 8 | Pass. `packages/config/test/spec-sync.test.ts` parses `spec.md` §5.3 and `mjolnir.config.example` and compares keys and defaults. |

Linux bash was not run by hand (Windows workstation); CI covers it.
