# Cleft Care EMR — Technical Specification

Version 0.1 · 2026-09-19 · Status: baseline for Stage 1 (see `plan/`).

This document is the single technical reference for the Cleft Care EMR starter. `CLAUDE.md` and every file under `plan/` cite sections of this document as `§N` (for example `§6.4`). When code and this document disagree, fix one of them in the same change.

Conventions: **MUST** / **MUST NOT** / **SHOULD** / **MAY** are normative. Identifiers in `code font` are the exact names used in the repository (tables, interfaces, config keys, scripts).

---

## Table of contents

1. Purpose & scope
2. Glossary
3. Product requirements
4. Architecture overview
5. Configuration (`mjolnir.config`) & scripts
6. Multi-tenancy
7. Data layer
8. Migrations & deployment
9. Authentication, MFA & authorization
10. API conventions
11. Core modules
12. Fast-path stores & background jobs
13. Integrations (Meta)
14. Security
15. i18n & user-generated content
16. Admin panel
17. Logging & observability
18. Testing strategy
19. Local development & operations
20. Roadmap

---

## 1. Purpose & scope

### 1.1 What Cleft Care EMR is

Cleft Care EMR is a reusable starter codebase for products that need an administration panel and an HTTP API from day one. It ships:

- `apps/adminpanel`: a React single-page application (the "panel").
- `apps/api`: a Node.js HTTP API (Fastify) plus a background `worker` process.
- Shared packages for configuration, database access, validation schemas, cryptography, i18n, storage, email templates, integrations and translation.

A new project starts by cloning this repository, running `./script/reconfigure.sh`, then `./script/service.sh start`, and then adding its own modules on top of the conventions described here.

### 1.2 What Cleft Care EMR is not

- Not a CMS, not an e-commerce platform, not a public marketing site.
- Not a hosted SaaS control plane. It contains what a single product needs to run one or many tenants on infrastructure the operator controls.
- Not framework-agnostic. Fastify, React, Drizzle and the choices in §4 are fixed; alternatives are out of scope.

### 1.3 Maxims

Decisions are made in this order of priority:

1. **Security.** Default-deny, least privilege, encrypted secrets, audited mutations, strict tenant isolation.
2. **Performance.** Schema-driven serialization, connection pooling, no per-request reflection, optional Redis fast paths.
3. **Flexibility.** Pluggable drivers (database dialect, storage, translation, stores) behind small interfaces; single-tenant by default, multi-tenant by configuration.

When two maxims conflict, the higher one wins and the trade-off is documented in this file.

### 1.4 Operating modes

- **Single-tenant (default).** `TENANCY_MODE=single`. One database, one organization (the *system tenant*), one panel. Nothing about tenants is visible to end users.
- **Multi-tenant.** `TENANCY_MODE=multi`. The system tenant becomes the *platform*; additional tenants get their own database, users, settings, storage prefix and panel URL. Switching modes requires no data migration (§6.1).

### 1.5 Scale assumptions

- Hundreds of tenants, tens of thousands of users per tenant, single region.
- One API deployment serves all tenants; tenant databases live on a shared cluster or on external servers.
- One Meta App at platform level shared by all tenants (bring-your-own app per tenant is roadmap, §20).

### 1.6 Language policy

- Specification, code, comments, commit messages, logs and runbooks: **English**.
- The product itself is multilingual (§15): every user-facing string is translatable and `en` and `es` ship complete.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Tenant** | An isolated organization with its own database, users, roles, settings, files and integrations. Identified by an immutable `id` (UUIDv7) and a URL-safe `slug`. |
| **System tenant** | The special tenant that exists in every installation. Its slug is `admin`. In `single` mode it is the only tenant. In `multi` mode its users may hold *platform permissions*. |
| **Platform** | The set of capabilities that manage tenants: registry, provisioning, migrations, impersonation, platform settings. Only available in `multi` mode and only to system tenant users with `platform.*` permissions. |
| **System DB** | The database of the system tenant. It contains the *tenant schema* (like every tenant DB) plus the *platform schema* (§7.4). |
| **Tenant DB** | A database that contains only the tenant schema. |
| **Context (`ctx`)** | Per-request object built by the API (`request.ctx`) that carries the resolved tenant, its database router, the authenticated principal, locale and request id. Every tenant-scoped operation goes through it. |
| **Principal** | Whoever is acting: a user session, an API key, an impersonation session or the system (jobs, seeds). |
| **Impersonation** | A platform admin opening a tenant session under a tenant-defined role, fully audited, time-boxed. |
| **Resolution** | How the request's tenant is determined: hint (`X-Tenant` header, `/site/<slug>` path, subdomain) validated against the session. |
| **Store** | An interface with a `sql` and a `redis` implementation selected at boot (`SessionStore`, `CacheStore`, `RateLimitStore`, `LockProvider`, `EventBus`, `JobQueue`). |
| **Driver** | An implementation chosen by configuration: database dialect (`postgres`, `mariadb`), storage (`local`, `s3`), translation provider (`none`, `libretranslate`, `deepl`, `llm`), AI provider (`none`, `openai-compatible`, `anthropic`). |
| **Cron** | A recurring job declared in code with `defineCron`: `platform` scope runs once per installation, `tenant` scope runs once per active tenant. Configurable at runtime in three layers (§12.6). |
| **Task** | A one-off unit of work of a declared task type (`defineTask`) executed by the worker with progress, result and cancellation. Created manually, by a routine (`scheduled_tasks`), by the API or by the AI agent (§12.6). |
| **Channel** | A connected external account used for messaging: a WhatsApp Business phone number, a Facebook Page, an Instagram professional account. |
| **Generated file** | A file written by `packages/config` from `mjolnir.config`. It carries a `GENERATED` header and is never edited by hand. |
| **Step-up** | Re-verifying MFA within a short window before a sensitive action. |
| **UI locale** | The language the interface is rendered in for the current user. |
| **Content locale** | The language a specific piece of user-generated text was written in (`source_locale`). |

---

## 3. Product requirements

### 3.1 Personas

| Persona | Mode | Needs |
|---|---|---|
| **Operator** | both | Installs and runs the system; edits `mjolnir.config`; runs scripts; reads logs; deploys. |
| **Tenant owner / admin** | both | Manages users, roles, settings, SMTP, storage usage, integrations, MFA policy of their organization. |
| **Tenant member** | both | Uses the modules the project adds on top of the starter; uses the inbox tools when enabled. |
| **Platform admin** | multi | Creates, suspends, migrates and impersonates tenants; manages platform settings and the shared Meta app. |
| **Developer** | both | Extends the starter following `CLAUDE.md`; adds modules, tables, permissions, settings and translations. |

### 3.2 Feature map

| Area | Single mode | Multi mode | Spec |
|---|---|---|---|
| Users, invitations, password reset | ✔ | ✔ per tenant | §9, §11.1 |
| Roles & permissions (RBAC) | ✔ | ✔ per tenant + platform permissions | §9.7 |
| Sessions (cookie) + API keys with scopes | ✔ | ✔ per tenant | §9.1, §9.6 |
| MFA: TOTP, email OTP, WhatsApp OTP, recovery codes | ✔ | ✔ policy per tenant | §9.4 |
| Audit log (append-only) | ✔ | ✔ per tenant; platform actions in system DB | §11.3 |
| Settings registry with generated UI | ✔ | platform + tenant scopes | §11.4 |
| Files & media (`local`, `s3` drivers) | ✔ | ✔ per-tenant prefix | §11.5 |
| Email via SMTP (tenant SMTP + platform SMTP) | ✔ | ✔ | §11.6 |
| Background jobs, configurable crons, routine and one-off tasks, events, cache, rate limits | ✔ | ✔ tenant-aware, per-tenant overrides | §12 |
| Tenant registry, provisioning, suspension | – | ✔ | §6.5 |
| Tenant resolution by subdomain and/or path | – | ✔ | §6.3 |
| Impersonation (under tenant rules) | – | ✔ | §6.6 |
| Meta messaging inbox (WhatsApp, Messenger, Instagram DM) | ✔ | ✔ per tenant | §13.5 |
| Content translation of user-generated text | ✔ | ✔ provider per tenant | §15.4 |
| AI capabilities: image analysis, speech to text, text to speech, agent chat over system tasks (opt-in) | ✔ | ✔ provider and features per tenant | §11.7 |
| Structured logs to files (service, error and performance streams), Loki-ready | ✔ | ✔ | §17 |
| Postgres or MariaDB by configuration | ✔ | ✔ | §7.1 |
| Read-only replica routing | ✔ | ✔ per tenant | §7.3 |
| Optional Redis fast paths | ✔ | ✔ | §12.1 |

### 3.3 Non-goals (v1)

- Billing, subscriptions, metering.
- Public sign-up flows (users enter by invitation; tenants are created by platform admins).
- Real-time collaboration/CRDTs.
- Mobile applications.
- Per-tenant Meta apps, SSO/OIDC, passkeys, AI model training or fine-tuning (all roadmap, §20).

---

## 4. Architecture overview

### 4.1 Stack

| Layer | Choice | Notes |
|---|---|---|
| Runtime | Node.js 24 LTS, TypeScript 5.9 (strict), ESM | `engines` enforced in `package.json`; `apps/api` is bundled with `tsup` for production (workspace packages are inlined; their runtime dependencies such as `pg`, `uuid` and `@node-rs/argon2` are declared on `apps/api` so the bundle resolves them from its own `node_modules`), run with `tsx` in development |
| API | Fastify 5 | Schema-driven validation (Ajv) and serialization (fast-json-stringify) |
| Validation | TypeBox 0.34 | One schema feeds Fastify, OpenAPI, the generated client and `react-hook-form` |
| Database | PostgreSQL (reference) or MariaDB, selected by `DB_DRIVER` | Drizzle ORM; `pg` and `mysql2` drivers |
| Fast paths | Optional Redis (`ioredis`) | `sql` implementations used when `REDIS_URL` is empty |
| Jobs | pg-boss (Postgres) · BullMQ (Redis) · SQL queue over the `jobs` table with lease claims (MariaDB) | Behind `JobQueue` (§12.5); crons and routine tasks are driven by the worker scheduler with `cron-parser` (§12.6) |
| Panel | React 19, Vite 7, TypeScript, React Router 7 (framework-less, `react-router` package), TanStack Query 5, Tailwind CSS 4, shadcn/ui on the unified `radix-ui` package, react-i18next, react-hook-form | SPA, static build |
| API client | `openapi-typescript` + `openapi-fetch` generated from the API's OpenAPI document | `packages/api-client` |
| Password hashing | Argon2id (`@node-rs/argon2`) | §14.3 |
| Crypto | AES-256-GCM with key ids (`packages/crypto`) | §14.4 |
| Email | Nodemailer over SMTP | §11.6 |
| Storage | AWS SDK v3 (S3-compatible) · local filesystem | §11.5 |
| AI providers | `packages/ai` with `openai-compatible` and `anthropic` drivers over `safeFetch` | §11.7 |
| Logging | pino → stdout + JSON-lines files (`pino-roll`) | §17 |
| Monorepo | pnpm workspaces + Turborepo | §4.2 |
| Tests | Vitest 4 (one root config with a project per package), testcontainers, Playwright (optional) | §18 |

### 4.2 Repository layout

```
mjolnir.js/
├── mjolnir.config                # single source of configuration (gitignored)
├── mjolnir.config.example        # committed template with every key documented
├── CLAUDE.md
├── spec.md
├── plan/                         # implementation stages (00-overview.md … 12-ai.md)
├── script/
│   ├── reconfigure.sh            # interactive setup; regenerates every generated file
│   └── service.sh                # start | stop | status | restart | logs for dev services
├── apps/
│   ├── api/                      # Fastify API + worker entry point
│   │   ├── src/
│   │   │   ├── server.ts         # builds the Fastify instance
│   │   │   ├── main.ts           # API process entry
│   │   │   ├── worker.ts         # worker process entry
│   │   │   ├── jobs/             # runtime.ts (worker runtime: handlers, run wrapper, task runner), scheduler.ts (crons, routines)
│   │   │   ├── plugins/          # ctx, auth, tenancy, logging, rate-limit, security headers…
│   │   │   ├── modules/<name>/   # routes.ts · service.ts · repository.ts · schemas.ts · jobs.ts (jobs, crons, task types) · index.ts
│   │   │   └── lib/              # shared helpers (problem details, pagination, safeFetch, perf, jobs registry…)
│   │   └── test/                 # unit, integration, isolation suites
│   └── adminpanel/               # React SPA
│       └── src/
│           ├── app/              # router, providers, layouts
│           ├── features/<name>/  # pages, components, hooks per module
│           ├── components/       # shared UI (shadcn/ui based)
│           └── lib/              # api client wrapper, auth store, i18n init
├── packages/
│   ├── config/                   # mjolnir.config parser, TypeBox schema, generators (CLI: config:generate, config:validate)
│   ├── db/                       # dialect-agnostic table layer, schemas, migrations, DbRouter, TenantDbManager, CLI db:*
│   ├── schemas/                  # TypeBox schemas shared by API and panel (DTOs, enums, permission catalog)
│   ├── api-client/               # generated OpenAPI types + typed fetch client
│   ├── crypto/                   # AES-256-GCM envelope encryption, hashing helpers, key providers
│   ├── i18n/                     # message catalogs (en, es) + loader + i18n:check
│   ├── email-templates/          # MJML/React-email templates, localized
│   ├── storage/                  # StorageDriver + local/s3 implementations
│   ├── integrations/             # connector interfaces, Meta implementations, webhook verification
│   ├── translation/              # TranslationProvider + drivers, language detection
│   ├── ai/                       # Chat/Vision/SpeechToText/TextToSpeech providers + drivers (none, openai-compatible, anthropic)
│   ├── tsconfig/                 # shared tsconfig bases
│   └── eslint-config/            # shared lint rules
├── infra/
│   ├── docker-compose.yml        # postgres | mariadb, mailpit, minio, redis, libretranslate, loki/grafana (profiles)
│   ├── .env                      # GENERATED
│   └── caddy/                    # example reverse-proxy configs for subdomain and path topologies
├── docs/
│   └── runbooks/                 # operational procedures (provisioning, key rotation, restore…)
├── logs/                         # GENERATED at runtime, gitignored
├── data/                         # local volumes: db, minio, storage, redis (gitignored)
└── .run/                         # PID files written by service.sh (gitignored)
```

Package names use the `@mjolnir/` scope (`@mjolnir/api`, `@mjolnir/adminpanel`, `@mjolnir/db`, …).

### 4.3 Processes

| Process | Entry | Responsibility |
|---|---|---|
| `api` | `apps/api/src/main.ts` | HTTP server: routes, auth, webhooks, file serving, SSE. Enqueues jobs; never runs them. |
| `worker` | `apps/api/src/worker.ts` | Consumes `JobQueue`, runs the scheduler (crons and routine tasks, §12.6), executes tasks, listens to `EventBus`. Same codebase and config as `api`; started as a separate process. Writes a health line to the service log every minute; on `SIGTERM` it stops taking jobs and waits up to 30 s for the in-flight ones. |
| `panel` | `apps/adminpanel` | Static SPA served by a CDN/reverse proxy (production) or Vite dev server (development). |

Both `api` and `worker` load the same `apps/api/.env`. The worker MUST be able to run with several replicas; jobs are idempotent (§12.5) and the scheduler tick is serialized through `LockProvider` (§12.6).

### 4.4 Deployment topologies

**Subdomain topology** (`TENANCY_RESOLUTION=subdomain`)

```
https://admin.SITE.com      → panel (system tenant / platform)
https://<slug>.SITE.com     → panel (tenant <slug>)
https://api.SITE.com        → api
```

Panel and API are same-site (same registrable domain), so session cookies use `SameSite=Lax` and CORS allows `https://*.SITE.com` origins computed from `APP_BASE_DOMAIN`. Requires a wildcard DNS record and a wildcard TLS certificate.

**Path topology** (`TENANCY_RESOLUTION=path`)

```
https://app.SITE.com/admin           → panel (system tenant / platform)
https://app.SITE.com/site/<slug>     → panel (tenant <slug>)
https://app.SITE.com/api/*           → api (reverse-proxied, path prefix stripped)
```

Everything is same-origin; no CORS, no wildcard certificate. This is the default and the recommended topology for small deployments.

**Both** (`TENANCY_RESOLUTION=both`) accepts either form of hint; useful during a migration between topologies.

In `single` mode the panel is served at the site root (`https://app.SITE.com/`) and the API at `/api`; resolution settings are ignored.

### 4.5 Request lifecycle

1. Reverse proxy terminates TLS, forwards to `api` (respecting `SECURITY_TRUST_PROXY`).
2. `requestId` plugin: reads `X-Request-Id` or generates one; attaches to logger.
3. Security plugin: security headers, CORS check, body limits.
4. Tenancy plugin (§6.3): computes the *tenant hint* from `X-Tenant`, path prefix or subdomain; loads the tenant record from the registry cache; rejects unknown or suspended tenants.
5. Auth plugin (§9): reads the per-tenant session cookie or the `Authorization: Bearer mj_…` API key; loads the principal; verifies the principal belongs to the hinted tenant (403 on mismatch).
6. `ctx` plugin: builds `request.ctx` (§6.4) with the tenant's `DbRouter`, principal, locale (§15.1), permissions and `audit()` helper.
7. Route handler: validated body/query/params (TypeBox), business logic in `service.ts`, data access via `ctx.db`, mutations write audit entries, jobs enqueued with `tenantId`.
8. Response serialized from the route's response schema; errors converted to Problem Details (§10.3); the log line in the service log carries `tenant`, `requestId`, `userId`, status and latency. When the latency exceeds `perf.slow_request_ms`, an `http.slow_request` event is also written to the performance log (§17.5).

---

## 5. Configuration (`mjolnir.config`) & scripts

### 5.1 Principles

- `mjolnir.config` at the repository root is the **only** place where configuration is written by humans.
- It is **gitignored**. `mjolnir.config.example` is committed and documents every key with its default.
- Every other configuration file consumed by an app, package or infrastructure service is **generated** from it by `packages/config` and carries the header `# GENERATED by script/reconfigure.sh from mjolnir.config — do not edit`. Generated files are gitignored.
- Any new app, package or service added to the repository MUST take its configuration from `mjolnir.config` by adding keys to the example, to the TypeBox schema in `packages/config` and to a generator. No exceptions, no hand-written `.env`.
- Whenever `mjolnir.config` changes, `./script/reconfigure.sh` is run again. The API refuses to start if a generated file is older than `mjolnir.config` (hash mismatch, §5.6).
- **Settings first, `mjolnir.config` last.** A new option is a setting of the registry (§11.4, platform or tenant scope, secrets encrypted) unless it must be known before the database is reachable: DSNs, tenancy topology and public URLs, root secrets (encryption keys, state secret), network and SSRF guards (`SECURITY_TRUST_PROXY`, `SECURITY_CORS_EXTRA_ORIGINS`, `AI_ALLOW_HOSTS`), logger bootstrap, locales bundled into the panel build, and dev services. Everything else lives in the settings so the file stays short; the keys that moved there are listed in §5.3 "Moved to platform settings". A request to put a setting-capable option in `mjolnir.config` is questioned before it is accepted (CLAUDE.md rule 1).
- Any change to the set of keys (add, remove, rename, move to a setting) updates `script/reconfigure.sh` in the same change: its prompts, defaults, generated secrets and `MOVED_KEYS` (a test keeps that list equal to `RUNTIME_KEYS`).

### 5.2 File format

`KEY=VALUE` lines, one per line; `#` starts a comment; blank lines allowed; values MAY be wrapped in single or double quotes; no variable interpolation; no multi-line values. Lists are comma-separated. Booleans are `true`/`false`. The format is sourceable by bash (`set -a; . ./mjolnir.config; set +a`) and parsed by `packages/config` without third-party dependencies.

Keys are grouped by prefix. The complete key table is in §5.3; the example file reproduces it with comments.

### 5.3 Key reference

Legend for *Consumers*: `api` (API and worker), `panel` (via `VITE_*`), `infra` (docker compose), `db` (drizzle-kit and `db:*` CLI), `scripts`.

Keys marked **secret** in `packages/config` (passwords, API keys, signing and encryption material, and every DSN or URL that may embed credentials: `DB_URL`, `DB_READONLY_URL`, `DB_ADMIN_URL`, `REDIS_URL`) are never mapped to the panel, never echoed by the scripts (prompts show `********`) and their values are omitted from validation messages.

#### `APP_*` — identity and public URLs

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `APP_ENV` | `development` · `test` · `production` | `development` | no | all |
| `APP_URL` | URL of the panel origin | `http://localhost:5173` | yes | api (links in emails, CORS), panel |
| `APP_API_URL` | Public URL of the API as seen by browsers | `http://localhost:5173/api` | yes | api (OAuth redirect URIs, signed URLs), panel |
| `APP_BASE_DOMAIN` | hostname | `localhost` | in subdomain resolution | api, panel |
| `APP_DEFAULT_LOCALE` | locale code | `en` | no | api, panel, db |
| `APP_SUPPORTED_LOCALES` | list; each needs a catalog (§15.2) | `en,es` | no | api, panel |
| `APP_OWNER_EMAIL` | email | `owner@example.com` | no | db (first owner created by `pnpm seed`) |

#### `TENANCY_*` — tenancy mode and resolution

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `TENANCY_MODE` | `single` · `multi` | `single` | no | api, panel, db |
| `TENANCY_RESOLUTION` | `subdomain` · `path` · `both` | `path` | no (multi) | api, panel |
| `TENANCY_PATH_PREFIX` | path | `/site` | no | api, panel |
| `TENANCY_ADMIN_SUBDOMAIN` | label | `admin` | no | api, panel |
| `TENANCY_API_SUBDOMAIN` | label | `api` | no | api |
| `TENANCY_MAX_TENANT_POOLS` | integer | `50` | no | api, db |
| `TENANCY_DB_NAME_PREFIX` | identifier prefix | `mj_t_` | no | api |

#### `DB_*` — primary database

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `DB_DRIVER` | `postgres` · `mariadb` | `postgres` | no | api, db, infra |
| `DB_URL` | DSN of the system DB | `postgres://mjolnir:mjolnir@127.0.0.1:5432/mjolnir` | yes | api, db |
| `DB_ADMIN_URL` | DSN of a role allowed to `CREATE DATABASE` / `CREATE USER` | empty | multi + managed provisioning | api |
| `DB_POOL_MIN` | integer | `0` | no | api, db |
| `DB_POOL_MAX` | integer | `10` | no | api, db |
| `DB_TENANT_POOL_MAX` | integer per tenant pool | `5` | no | api, db |
| `DB_SSL` | bool | `false` | no | api, db |
| `DB_LOG_QUERIES` | bool | `false` | no | api, db |

#### `DB_READONLY_*` — read replica (optional)

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `DB_READONLY_URL` | DSN | empty | no | api, db |
| `DB_READONLY_POOL_MAX` | integer | `10` | no | api, db |

#### `REDIS_*` — optional fast paths

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `REDIS_URL` | `redis://…` | empty | no | api |
| `REDIS_REQUIRED` | bool | `false` | no | api |
| `REDIS_KEY_PREFIX` | string | `mj` | no | api |

#### `AI_*` — AI providers (§11.7, Stage 12)

| Key | Type | Default | Required | Consumers |
|---|---|---|---|---|
| `AI_ALLOW_HOSTS` | comma-separated hosts AI calls may reach on private or loopback addresses (§14.5) | empty | no | api, worker |

#### Moved to platform settings

Everything that does not have to be known before the database is reachable lives in the platform settings of the system database (§11.4), edited in *Settings* of the system tenant (secrets encrypted with `packages/crypto`, step-up to change them). The API and the worker serve them on `config.<KEY>` from a live snapshot (`apps/api/src/lib/platform-config.ts`: loaded at boot, refreshed every 60 s and at once on `platform:settings`), so a change needs no restart except where noted. A value still present in an old `mjolnir.config` is imported once by `reconfigure.sh` (`pnpm settings:import-legacy`) and then dropped from the file; `config:validate` warns about any that remain. `APP_TIMEZONE` was removed (unused; tenants have `general.timezone`).

| Old key | Setting | Default | Settings tab | Notes |
|---|---|---|---|---|
| `APP_NAME` | `platform.name` | `Cleft Care EMR` | General | — |
| `SECURITY_SESSION_IDLE_MINUTES` | `platform.security.session_idle_minutes` | `60` | Security | — |
| `SECURITY_SESSION_ABSOLUTE_HOURS` | `platform.security.session_absolute_hours` | `12` | Security | — |
| `SECURITY_LOGIN_MAX_ATTEMPTS` | `platform.security.login_max_attempts` | `5` | Security | — |
| `SECURITY_LOGIN_LOCK_MINUTES` | `platform.security.login_lock_minutes` | `15` | Security | — |
| `TENANCY_IMPERSONATION_ENABLED` | `platform.tenancy.impersonation_enabled` | `true` | Security | — |
| `TENANCY_IMPERSONATION_MAX_MINUTES` | `platform.tenancy.impersonation_max_minutes` | `60` | Security | — |
| `TENANCY_RESERVED_SLUGS` | `platform.tenancy.reserved_slugs` | `admin,api,app,www,mail,platform,system,static,files,health` | Security | — |
| `STORAGE_DRIVER` | `platform.storage.driver` | `local` | System | restart |
| `STORAGE_LOCAL_ROOT` | `platform.storage.local_root` | `./data/storage` | System | restart |
| `STORAGE_S3_ENDPOINT` | `platform.storage.s3_endpoint` | (empty) | System | restart |
| `STORAGE_S3_REGION` | `platform.storage.s3_region` | `us-east-1` | System | restart |
| `STORAGE_S3_BUCKET` | `platform.storage.s3_bucket` | (empty) | System | restart |
| `STORAGE_S3_ACCESS_KEY` | `platform.storage.s3_access_key` | (empty) | System | restart |
| `STORAGE_S3_SECRET_KEY` | `platform.storage.s3_secret_key` | (empty) | System | secret, encrypted, restart |
| `STORAGE_S3_FORCE_PATH_STYLE` | `platform.storage.s3_force_path_style` | `false` | System | restart |
| `STORAGE_MAX_UPLOAD_MB` | `platform.storage.max_upload_mb` | `25` | System | — |
| `STORAGE_SIGNED_URL_TTL_SECONDS` | `platform.storage.signed_url_ttl_seconds` | `900` | System | — |
| `SMTP_HOST` | `platform.smtp.host` | `127.0.0.1` | Email | — |
| `SMTP_PORT` | `platform.smtp.port` | `1025` | Email | — |
| `SMTP_SECURE` | `platform.smtp.secure` | `false` | Email | — |
| `SMTP_USER` | `platform.smtp.user` | (empty) | Email | — |
| `SMTP_PASSWORD` | `platform.smtp.password` | (empty) | Email | secret, encrypted |
| `SMTP_FROM_EMAIL` | `platform.smtp.from_email` | `no-reply@localhost` | Email | — |
| `SMTP_FROM_NAME` | `platform.smtp.from_name` | `Cleft Care EMR` | Email | — |
| `SMTP_TENANT_FALLBACK_TO_PLATFORM` | `platform.smtp.tenant_fallback` | `true` | Email | — |
| `META_ENABLED` | `platform.meta.enabled` | `false` | Messaging | — |
| `META_APP_ID` | `platform.meta.app_id` | (empty) | Messaging | — |
| `META_APP_SECRET` | `platform.meta.app_secret` | (empty) | Messaging | secret, encrypted |
| `META_LOGIN_CONFIG_ID` | `platform.meta.login_config_id` | (empty) | Messaging | — |
| `META_WA_EMBEDDED_SIGNUP_CONFIG_ID` | `platform.meta.wa_embedded_signup_config_id` | (empty) | Messaging | — |
| `META_WEBHOOK_VERIFY_TOKEN` | `platform.meta.webhook_verify_token` | (empty) | Messaging | secret, encrypted |
| `META_GRAPH_VERSION` | `platform.meta.graph_version` | `v23.0` | Messaging | — |
| `TRANSLATION_DEFAULT_PROVIDER` | `platform.translation.default_provider` | `none` | Translation | — |
| `TRANSLATION_LIBRETRANSLATE_URL` | `platform.translation.libretranslate_url` | `http://127.0.0.1:5000` | Translation | — |
| `TRANSLATION_LIBRETRANSLATE_API_KEY` | `platform.translation.libretranslate_api_key` | (empty) | Translation | secret, encrypted |
| `TRANSLATION_DEEPL_API_KEY` | `platform.translation.deepl_api_key` | (empty) | Translation | secret, encrypted |
| `TRANSLATION_LLM_BASE_URL` | `platform.translation.llm_base_url` | (empty) | Translation | — |
| `TRANSLATION_LLM_API_KEY` | `platform.translation.llm_api_key` | (empty) | Translation | secret, encrypted |
| `TRANSLATION_LLM_MODEL` | `platform.translation.llm_model` | (empty) | Translation | — |
| `AI_ENABLED` | `platform.ai.enabled` | `false` | AI | — |
| `AI_DRIVER` | `platform.ai.driver` | `none` | AI | — |
| `AI_BASE_URL` | `platform.ai.base_url` | (empty) | AI | — |
| `AI_API_KEY` | `platform.ai.api_key` | (empty) | AI | secret, encrypted |
| `AI_SPEECH_BASE_URL` | `platform.ai.speech_base_url` | (empty) | AI | — |
| `AI_SPEECH_API_KEY` | `platform.ai.speech_api_key` | (empty) | AI | secret, encrypted |
| `AI_CHAT_MODEL` | `platform.ai.chat_model` | (empty) | AI | — |
| `AI_VISION_MODEL` | `platform.ai.vision_model` | (empty) | AI | — |
| `AI_STT_MODEL` | `platform.ai.stt_model` | (empty) | AI | — |
| `AI_TTS_MODEL` | `platform.ai.tts_model` | (empty) | AI | — |
| `AI_TIMEOUT_MS` | `platform.ai.timeout_ms` | `60000` | AI | — |
| `LOG_CLIENT_ERRORS_ENABLED` | `platform.log.client_errors_enabled` | `true` | System | — |

#### `LOG_*` — logging

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `LOG_LEVEL` | `trace`…`fatal` | `info` | no | api |
| `LOG_DIR` | path | `./logs` | no | api, scripts |
| `LOG_PRETTY` | bool (stdout pretty printing) | `true` in development | no | api |
| `LOG_ROTATE_MAX_SIZE_MB` | integer | `50` | no | api |
| `LOG_ROTATE_MAX_FILES` | integer | `10` | no | api |
| `LOG_PERF_ENABLED` | bool; enables the performance log stream and page timing reports (§17.5) | `true` | no | api, worker, panel |
| `LOG_METRICS_TOKEN` | secret; bearer token required by `GET /metrics`; empty disables the endpoint (Stage 9) | empty | no | api, worker |
| `LOG_OTEL_EXPORTER_URL` | url; OTLP/HTTP endpoint for traces; empty disables tracing (Stage 9) | empty | no | api, worker |

#### `SECURITY_*` — secrets and policies

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `SECURITY_ENCRYPTION_KEYS` | list of `kid:base64(32 bytes)` | generated by `reconfigure.sh` | yes | api, db |
| `SECURITY_ENCRYPTION_ACTIVE_KID` | kid | `k1` | yes | api, db |
| `SECURITY_STATE_SECRET` | base64 (32 bytes) | generated | yes | api |
| `SECURITY_TRUST_PROXY` | bool or CIDR list | `false` | no | api |
| `SECURITY_CORS_EXTRA_ORIGINS` | list of origins | empty | no | api |
| `SECURITY_API_KEY_PREFIX` | string | `mj` | no | api |

#### `SERVICES_*` — development services managed by `service.sh`

| Key | Type / values | Default | Required | Consumers |
|---|---|---|---|---|
| `SERVICES_DATA_DIR` | path | `./data` | no | infra, scripts |
| `SERVICES_API_HOST` | bind address | `127.0.0.1` | no | api, scripts |
| `SERVICES_API_PORT` | integer | `3000` | no | api, panel (dev proxy), scripts |
| `SERVICES_PANEL_PORT` | integer | `5173` | no | panel, scripts |
| `SERVICES_WORKER_ENABLED` | bool | `true` | no | scripts |
| `SERVICES_DB_MANAGED` | bool (compose runs the DB) | `true` | no | infra, scripts |
| `SERVICES_DB_PORT` | integer | `5432` (`3306` for mariadb) | no | infra |
| `SERVICES_MAILPIT_ENABLED` | bool | `true` | no | infra |
| `SERVICES_MAILPIT_SMTP_PORT` | integer | `1025` | no | infra |
| `SERVICES_MAILPIT_UI_PORT` | integer | `8025` | no | infra |
| `SERVICES_MINIO_ENABLED` | bool | `false` | no | infra |
| `SERVICES_MINIO_PORT` | integer | `9000` | no | infra |
| `SERVICES_MINIO_CONSOLE_PORT` | integer | `9001` | no | infra |
| `SERVICES_REDIS_ENABLED` | bool | `false` | no | infra |
| `SERVICES_REDIS_PORT` | integer | `6379` | no | infra |
| `SERVICES_LIBRETRANSLATE_ENABLED` | bool | `false` | no | infra |
| `SERVICES_LIBRETRANSLATE_PORT` | integer | `5000` | no | infra |
| `SERVICES_OBSERVABILITY_ENABLED` | bool (Loki + Alloy + Grafana) | `false` | no | infra |
| `SERVICES_GRAFANA_PORT` | integer | `3001` | no | infra |
| `SERVICES_PROMETHEUS_PORT` | integer | `9090` | no | infra |

### 5.4 Validation

`packages/config` exposes:

- `parseMjolnirConfig(text): Record<string, string>` — the dependency-free parser.
- `ConfigSchema` — a TypeBox object with every key, its type, default and description. Cross-field rules (for example `DB_URL`'s scheme matching `DB_DRIVER`, `DB_ADMIN_URL` for managed provisioning in `multi` mode, every `APP_SUPPORTED_LOCALES` entry having a message catalog in `@mjolnir/i18n`, since the panel refuses to start without one) are implemented as explicit checks after schema validation. `reconfigure.sh` applies the catalog check when it asks for the locales.
- `loadConfig(): MjolnirConfig` — parse + validate + apply defaults. Used by the generators and by the API at boot (through the generated `.env`, then re-validated with the same schema).
- CLI: `pnpm config:validate [file] [--strict]` (exit code 1 on configuration problems, 2 on usage or I/O errors, prints every problem; `[file]` is relative to the repository root and defaults to `mjolnir.config`, else the example) and `pnpm config:generate [file]` (validates in strict mode, then writes every generated file).

Semantics: an absent or empty value means *use the default*; keys marked *Required* have no default and an empty value is a problem. Unknown keys are warnings (kept, ignored); a key that moved to the platform settings is a warning too (ignored; `reconfigure.sh` imports it). `RuntimeKeysSchema` keeps the type and default of every moved key, so `MjolnirConfig` still exposes them and the API serves them live (§5.3). Strict mode additionally requires the generated secrets (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_STATE_SECRET`) to be present, which is what `reconfigure.sh` guarantees. An empty `DB_ADMIN_URL` in `multi` mode is a warning (managed provisioning unavailable, §6.5), not an error.

The API and worker MUST fail fast at boot with a readable list of configuration errors; they MUST NOT start with a partially valid configuration.

### 5.5 Generated files

| Generated file | Source keys | Consumer |
|---|---|---|
| `apps/api/.env` | every group except `SERVICES_PANEL_*`, `SERVICES_*_PORT` of infra services, plus derived `API_HOST`, `API_PORT`, `CONFIG_HASH` | api, worker |
| `apps/adminpanel/.env` | `VITE_APP_URL`, `VITE_API_URL`, `VITE_TENANCY_MODE`, `VITE_TENANCY_RESOLUTION`, `VITE_TENANCY_PATH_PREFIX`, `VITE_TENANCY_ADMIN_SUBDOMAIN`, `VITE_APP_BASE_DOMAIN`, `VITE_DEFAULT_LOCALE`, `VITE_SUPPORTED_LOCALES`, `VITE_DEV_API_PROXY_TARGET` (`http://SERVICES_API_HOST:SERVICES_API_PORT`), `VITE_DEV_PORT` | panel |
| `infra/.env` | `SERVICES_*`, `DB_DRIVER`, DB credentials parsed from `DB_URL` (`DB_USER`, `DB_PASSWORD`, `DB_NAME`), derived `COMPOSE_PROJECT_NAME` (`mjolnir`), `COMPOSE_PROFILES` (for example `postgres,mailpit,minio`), `SERVICES_DATA_DIR_ABS`, `LOG_DIR_ABS` (absolute bind-mount paths) and `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD` (`minioadmin`, development only) | docker compose |
| `packages/db/.env` | every key whose consumers (§5.3) include `db`: `DB_*` (except `DB_ADMIN_URL`), `TENANCY_MODE`, `TENANCY_MAX_TENANT_POOLS`, `SECURITY_ENCRYPTION_*`, `APP_ENV`, `APP_DEFAULT_LOCALE`, `APP_OWNER_EMAIL`, plus derived `CONFIG_HASH` | drizzle-kit, `db:*` CLI, `seed` |
| `infra/observability/prometheus/prometheus.yml` | `SERVICES_API_PORT`, `LOG_METRICS_TOKEN` (as the scrape job's bearer token) | Prometheus (§17.4) |
| `.run/config.hash` | SHA-256 of `mjolnir.config` | api boot check (§5.6), `service.sh status` |

Every generated file starts with the header `# GENERATED by script/reconfigure.sh from mjolnir.config — do not edit` followed by `# source hash: <sha256>` (no timestamp, so an unchanged configuration produces byte-identical files). Files that carry secrets are written with mode `0600`.

Rule: the panel never receives a secret. Generators MUST reject any attempt to map a key marked `secret` into `apps/adminpanel/.env`.

### 5.6 Staleness check

`packages/config` writes `CONFIG_HASH` into `apps/api/.env` and `.run/config.hash`. At boot the API recomputes the hash of `mjolnir.config` when the file exists (development) and refuses to start with the message `mjolnir.config changed after the last reconfigure; run ./script/reconfigure.sh`. `service.sh` performs the same comparison before starting anything (`mjolnir.config changed since the generated files were written: run ./script/reconfigure.sh`, exit code 2) and reports it as `stale` in `status`. In production images without `mjolnir.config` the check is skipped.

### 5.7 `script/reconfigure.sh`

No parameters. Bash ≥ 5 (Git Bash on Windows; see `docs/runbooks/first-deploy.md`). Non-interactive mode — stdin not a terminal, or `MJOLNIR_ASSUME_DEFAULTS=1` — takes the current value of every prompt (from `mjolnir.config`, else the example default); CI uses it. Behaviour:

1. **Preflight.** Verifies `node` (≥ 24), `pnpm` (via corepack), `docker compose` (only if any managed service is enabled), `git`. Prints what is missing and how to install it. When `pnpm` is missing, or does not run (on Windows it must also run from `cmd.exe`, which package scripts use; an npm install with `ignore-scripts=true` leaves pnpm 12 without its native binary), an interactive run offers to install the version pinned in `packageManager` (`corepack enable pnpm`, falling back to `npm install -g --ignore-scripts=false pnpm@<version>` when corepack cannot write its shims).
2. **Load current values.** If `mjolnir.config` exists, it is sourced and its values become the defaults of every prompt. Otherwise `mjolnir.config.example` supplies the defaults.
3. **Interactive prompts** grouped and ordered: application (env, URLs, locales), tenancy (mode; resolution and base domain only when `multi`), database (driver; managed or external; for managed: port, user, password, database name → composes `DB_URL`; for external: DSN; optional read-only DSN; optional admin DSN when `multi`), Redis (enabled?, URL, required?), the managed dev services that feed platform settings (MinIO, Mailpit, LibreTranslate), `AI_ALLOW_HOSTS`, logging, security, dev processes. SMTP, storage, Meta, translation and AI providers are **not** asked: they are platform settings edited in the panel (§5.3). Secrets that are empty are **generated** (`SECURITY_ENCRYPTION_KEYS`, `SECURITY_STATE_SECRET`). Secret prompts read without echo: Enter keeps the current value, `-` clears it. Every prompt validates its input (ports numeric, URLs well-formed, DSN scheme matches `DB_DRIVER`).
4. **Write `mjolnir.config`** preserving comments from the example and keeping unknown keys (with a warning). Keys that moved to the platform settings are dropped from the file; their old values, plus the values implied by the enabled dev services (Mailpit's SMTP port, MinIO's S3 endpoint and credentials, LibreTranslate's URL), are set aside in `.run/legacy-settings.config` (mode `0600`) for step 12.
5. **Create directories** under `SERVICES_DATA_DIR`: `db`, `storage`, `mailpit`, `minio`, `redis`, `libretranslate`; plus `LOG_DIR` and `.run`.
6. **Verify `.gitignore`** contains: `mjolnir.config`, `.env`, `*.env`, `!*.env.example`, `logs/`, `data/`, `.run/`, `node_modules/`, `dist/`, `coverage/`, `packages/api-client/openapi.json`, `infra/observability/prometheus/prometheus.yml`. Missing lines are appended.
7. **Install** dependencies: `pnpm install --frozen-lockfile` when `pnpm-lock.yaml` is unchanged, otherwise `pnpm install`.
8. **Generate** every generated file: `pnpm config:generate`.
9. **Start the database** (`./script/service.sh start db`) and wait for readiness when `SERVICES_DB_MANAGED=true`; otherwise test the connection to `DB_URL`.
10. **Migrate**: `pnpm db:migrate:system` (and `pnpm db:migrate:tenants` when `multi`).
11. **Seed**: `pnpm seed` (idempotent: system tenant, default roles, permission catalog, first owner user when none exists — credentials printed once).
12. **Import legacy settings**: `pnpm settings:import-legacy --file .run/legacy-settings.config` writes those values into the platform settings of the system database (secrets encrypted), skipping defaults and never overwriting a value set in the panel, then deletes the file.
13. **Summary**: prints the URLs, the first-run credentials (if created) and the next command: `./script/service.sh start`.

A failure in steps 9–12 does not abort the run. The script reads the command's output and names the likely cause:

- Docker not running.
- Database port taken.
- Stale `.env` files.
- Connection refused.
- Credentials rejected (for the managed database: `SERVICES_DATA_DIR/db/<driver>` was created with other credentials).
- Unknown database.
- Otherwise, the last `caused by:` line; the db CLI prints the whole cause chain of an error.

On a terminal it offers the fix it can apply, then retries: start the managed database, or `pnpm config:generate`. It then offers `retry | continue | abort`. Continuing, the only choice without a terminal, skips the database steps that depend on the failed one. The summary lists every command left pending and the script exits with code 2. The step output is kept only in memory because the seed prints the first owner's password.

The script is idempotent: running it twice without changes rewrites the same files and performs no destructive action. It never deletes data directories.

### 5.8 `script/service.sh`

```
./script/service.sh start   [db|infra|api|worker|panel|all]   # default: all
./script/service.sh stop    [db|infra|api|worker|panel|all]
./script/service.sh restart [target]
./script/service.sh status
./script/service.sh logs    [api|worker|panel] [-f]
```

- `infra` = every compose service enabled in `SERVICES_*` (database, mailpit, minio, redis, libretranslate; the observability profile joins in Stage 9). `db` = the database service only. When Docker is not installed, compose targets are skipped with a warning and `status` shows them as `unavailable` (`docker missing`); the Node processes still start, so an external database and SMTP server can be used without Docker.
- `api`, `worker`, `panel` are started as background Node processes (`pnpm --filter @mjolnir/api dev`, `pnpm --filter @mjolnir/api dev:worker`, `pnpm --filter @mjolnir/adminpanel dev`) with PID files in `.run/<name>.pid` and stdout/stderr redirected to `logs/<name>.out.log`.
- `start` refuses to run when `.run/config.hash` is missing or differs from the hash of `mjolnir.config` (prints the reconfigure hint). It starts `infra` first, waits for the database health check, then `api`, `worker` (if `SERVICES_WORKER_ENABLED`), then `panel`.
- `status` prints one line per service: name, state (`running`/`stopped`/`unhealthy`), PID, port, health (`GET /health/ready` for api, compose health for infra, HTTP 200 for panel), log file path, the URL it is reached at from the host (`localhost` and the published port; `APP_API_URL`/`APP_URL` too when they differ, e.g. the API behind the panel's `/api` proxy; both URLs for Mailpit and MinIO), and the config staleness state.
- `stop` sends `SIGTERM`, waits up to 15 s, then `SIGKILL`; compose services use `docker compose stop` (volumes are never removed). Under Git Bash the PID belongs to the shell wrapper, so the script also records the Windows PID (`.run/<name>.winpid`) and terminates the whole process tree with `taskkill /T /F`.
- Exit codes: `0` ok, `1` usage error, `2` service failed to start or is unhealthy.

---

## 6. Multi-tenancy

### 6.1 Modes

**`single` (default).** One database (`DB_URL`) containing both schema groups. Exactly one tenant row exists: the system tenant (`slug = admin`). Tenant resolution is bypassed: every request is attributed to the system tenant. `/platform/*` routes are not mounted; the panel hides the platform section. Cookies are named as in `multi` mode (`sid_admin`) so switching modes keeps sessions valid.

**`multi`.** The same system tenant becomes the platform. `/platform/*` routes are mounted; tenant resolution (§6.3) is enforced; provisioning (§6.5) and impersonation (§6.6) become available. Existing data is untouched: the system tenant keeps its users, settings and integrations. Switching back to `single` is allowed only when no non-system tenant is `active` (the API refuses to boot otherwise, with a clear message).

Switching is done by editing `TENANCY_MODE` and running `./script/reconfigure.sh`.

### 6.2 Schema groups

- **Tenant schema** (`packages/db/src/schema/tenant/*`): tables that describe one organization. Present in *every* database, including the system DB. Listed in §7.5.
- **Platform schema** (`packages/db/src/schema/platform/*`): tables that describe the installation. Present *only* in the system DB. Listed in §7.6.

A tenant DB never contains platform tables. Platform code never reads tenant tables through anything but the tenant's own `DbRouter`.

### 6.3 Tenant resolution

Inputs, in order of precedence:

1. `X-Tenant: <slug>` request header (always sent by the panel).
2. API key prefix: `mj_<slug>_…` (§9.6).
3. Signed tokens that embed the tenant id (file URLs §11.5, OAuth `state` §13.3, invitation and reset links §9.3).
4. Path prefix `TENANCY_PATH_PREFIX/<slug>` when the API is called through a same-origin path (`path`/`both`): the API reads it from the `Referer` pathname, since the API routes themselves never carry the slug.
5. Subdomain of the `Origin` (or `Host` for direct navigation) matched against `APP_BASE_DOMAIN` (`subdomain`/`both`). `TENANCY_ADMIN_SUBDOMAIN` maps to the system tenant.

The result is the **tenant hint**. Rules:

- Slugs are `^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])?$`, unique, immutable after creation, and never one of `platform.tenancy.reserved_slugs`.
- The hint is resolved against a cached tenant registry (`CacheStore` key `mj:platform:tenants:active`, TTL 60 s, invalidated on any tenant mutation, which also drops the in-process pool cache and notifies the other processes on the bus topic `platform:tenants`). The slugs in `platform.tenancy.reserved_slugs` (§5.3) can never be provisioned. Unknown slug → `404 tenant_not_found`. Suspended → `423 tenant_suspended`. Provisioning/deleting → `503 tenant_unavailable`.
- **The session is the authority.** Once the principal is loaded, its `tenant_id` MUST equal the hinted tenant, otherwise `403 tenant_mismatch`. A client can never widen its access by changing the hint. An API key resolves the tenant from the key's own slug; an explicit `X-Tenant` that names another slug answers `403 tenant_mismatch` too.
- Routes without a hint: `/health/*`, `/webhooks/*` (tenant resolved from `channel_routes`, §13.4), `/auth/*` (the hint is required: login is always to a specific tenant), `/platform/*` (hint MUST be the system tenant, otherwise `403 tenant_mismatch`; without a hint it resolves to the system tenant).
- In `single` mode the system tenant is resolved without a hint; a hint that names any other slug answers `404 tenant_not_found` (there is nothing else to serve).
- A tenant-scoped route can opt out of resolution with `config.tenant = false`; it is reserved for ingestion endpoints the panel calls before it knows its tenant (`/v1/client-errors`, `/v1/client-perf`, §16.4) and such requests have no `request.ctx`.
- A tenant-scoped request on a server started without a data layer (no `DB_URL`) answers `503 service_unavailable` instead of resolving.

### 6.4 Request context

```ts
interface RequestContext {
  requestId: string;
  tenant: { id: string; slug: string; isSystem: boolean; defaultLocale: string; status: TenantStatus };
  db: RequestDb;                // §7.3 — read / write / transaction, sticky to the primary after the first write
  principal:
    | { kind: 'user'; id: string; sessionId: string; roles: string[]; mfaVerifiedAt: Date | null }
    | { kind: 'api_key'; id: string; scopes: string[] }
    | { kind: 'impersonation'; platformUserId: string; sessionId: string; roleKey: string; expiresAt: Date; reason: string }
    | { kind: 'anonymous' };
  permissions: ReadonlySet<string>;
  locale: string;               // §15.1
  can(permission: string): boolean;
  require(permission: string): void;          // throws 403 problem
  requireStepUp(maxAgeMinutes?: number): void; // §9.5
  audit(entry: AuditInput): Promise<void>;     // §11.3
  jobs: JobQueue;                              // pre-bound with tenantId
  cache: CacheStore;                           // pre-prefixed with tenant id
  storage: StorageDriver;                      // pre-prefixed with tenant id
  log: Logger;                                 // child logger with tenant/request/user fields
}
```

`ctx` is the only path to tenant data. Repository functions take `ctx.db` (or a transaction from it), never a global connection. Jobs receive a `ctx` built by the worker from the job's `tenantId` (§12.6).

### 6.5 Tenant lifecycle

**Registry** (`tenants` table, §7.6) stores for each tenant: slug, name, status, `db_mode` (`managed` | `external`), encrypted primary DSN, encrypted optional read-only DSN, `schema_version`, default locale, `owner_email` (kept so a retried provisioning can invite the owner again), timestamps. Tenants in status `deleted` are hidden from the platform list, detail and health endpoints.

**Provisioning** is a job (`tenant.provision`) with idempotent steps recorded in `tenant_migration_runs` and the tenant's `status`:

1. `validate` — slug free and not reserved; for `external`, the DSN connects, the database is empty or already at a known schema version, and the role has DDL rights.
2. `create_db` — `managed` only: using `DB_ADMIN_URL`, create a dedicated role with a generated password and a database named `TENANCY_DB_NAME_PREFIX<slug>` owned by that role (no superuser, no access to other databases). Skip if both already exist.
3. `store_dsn` — encrypt the DSN (`packages/crypto`, AAD `tenants|db_url_enc|<tenantId>`) and save it.
4. `migrate` — run the tenant migration group to the current version.
5. `seed` — `seedTenantDatabase` (`packages/db/src/seed`): default roles, permission catalog, default settings (including an empty `translation.glossary`). The same function seeds the system tenant in `pnpm seed`.
6. `create_owner` — invite the first owner (email supplied at creation): an `invitations` row with the `owner` role in the **tenant** DB, sent through the **platform** SMTP (the tenant has no SMTP yet). The user row is created when the invitation is accepted (§9.3). Idempotent: skipped when the user or a pending invitation already exists.
7. `activate` — status `active`; invalidate the registry cache; emit `tenant.provisioned` on the `EventBus`.

Failures leave the tenant in `provisioning` with the failing step and error recorded; the platform panel offers *retry* (resumes from the failing step) and *abort* (runs deprovision).

**Suspension** (`suspended`): sessions of the tenant are revoked, webhooks for its channels are acknowledged but dropped, the scheduler stops fanning out crons to the tenant and skips its own routines (on restore `next_run_at` is recomputed forward, never replayed, §12.6), the panel shows a localized "suspended" page. Reversible.

**Deprovisioning** (`deleting` → `deleted`): requires platform permission `platform.tenants.delete` and a step-up; the starter takes no automatic dump (the operator dumps beforehand, `docs/runbooks/restore-from-backup.md`); soft-delete for 30 days (database kept, tenant hidden) then the cron `tenants.maintenance` (daily) enqueues `tenant.deprovision`, which drops the managed database and role. External databases are never dropped; the DSN is deleted from the registry. Derived rows in the system DB (`tenant_cron_state`, §12.6) are deleted.

### 6.6 Impersonation

Preconditions: `TENANCY_MODE=multi`, the platform setting `platform.tenancy.impersonation_enabled` is `true`, the tenant setting `security.impersonation_enabled` is `true` (default `true`), the caller is a system tenant user with `platform.tenants.impersonate`, has completed a step-up within 5 minutes and supplies a non-empty `reason`.

Flow:

1. `POST /platform/tenants/:id/impersonate { reason }`.
2. The API creates a **tenant session** for `<slug>` with `principal.kind = 'impersonation'`, `roleKey` = tenant setting `security.support_access_role` (default `'admin'`; the tenant can pick any of its roles or `'none'`, which refuses impersonation like `security.impersonation_enabled = false`), `expiresAt = now + min(platform.tenancy.impersonation_max_minutes, tenant setting security.impersonation_max_minutes)`.
3. An `impersonation_sessions` row is written in the system DB and an `audit_log` entry in **both** databases (`action = impersonation.start`).
4. The response sets the tenant cookie (`sid_<slug>`) and returns the tenant panel URL (`https://<slug>.SITE.com/` or `/site/<slug>/`). The platform session stays alive in its own cookie (`sid_admin`); both can be used at the same time.
5. Inside the tenant, **tenant rules apply**: permissions come from the tenant role, tenant settings and limits apply, `mfa_policy` of the tenant is considered satisfied by the platform step-up, and platform permissions are **not** present in `ctx.permissions`. `GET /auth/me` returns `user: null` and `impersonation: { platformUserId, roleKey, reason, expiresAt }` and the panel shows a persistent banner with an *End session* action.
6. Every mutation during the session is audited with `actor_type = impersonation`, `actor_id = <platform user id>`.
7. Ends on expiry, on `DELETE /auth/session`, on tenant suspension, or when the tenant disables impersonation (active sessions are revoked immediately). An `impersonation.end` audit entry closes the record.

No handoff token exists; the cookie is set directly because panel and API are same-site in both topologies.

### 6.7 Isolation guarantees

| Layer | Guarantee |
|---|---|
| Database | One database per tenant; per-tenant credentials for managed tenants; no cross-database queries; `ctx.db` is the only accessor. |
| Sessions | Session rows carry `tenant_id`; cookie names are per tenant (`sid_<slug>`); mismatch → 403. |
| Cache / rate limits / locks | Every key is prefixed `mj:<tenantId>:` by the pre-bound stores in `ctx`; platform keys use `mj:platform:`. |
| Jobs | Every job payload carries `tenantId`; the worker builds `ctx` from it; per-tenant fairness (§12.5). Cron overrides, routines and tasks live in the tenant database; the scheduler fans out from the tenant registry and never runs one tenant's routine under another tenant's `ctx` (§12.6). |
| Storage | Keys are `t/<tenantId>/…`; the local driver resolves and verifies the real path stays inside the tenant root. |
| Files served | Signed URLs embed the tenant id and expire. |
| Webhooks | `channel_routes` maps external ids to exactly one tenant; unknown ids are acknowledged and dropped. |
| Logs | Every line carries `tenant`; log files are shared but never exposed to tenants. |
| Tests | The isolation suite (§18.3) runs every tenant-scoped route against two tenants and fails on any leak. |

Pitfalls to avoid (each has a lint rule or a test): importing a Drizzle instance directly, accepting a `tenantId` from a request body, building cache keys by hand, running raw SQL with string interpolation, enqueuing jobs without `tenantId`.

---

## 7. Data layer

### 7.1 Dialect-agnostic table layer

`packages/db/src/dsl/` exposes a small set of builders that produce either `drizzle-orm/pg-core` or `drizzle-orm/mysql-core` column and table definitions depending on `DB_DRIVER`:

```ts
import { t } from '@mjolnir/db/dsl';

export const users = t.table('users', {
  id: t.id(),                          // uuid v7, primary key (uuid in pg, char(36) in mariadb)
  email: t.text('email').notNull(),     // text in pg, mediumtext in mariadb (never varchar(65535): strict mode rejects it)
  locale: t.text('locale', { length: 10 }), // varchar(10) in both
  status: t.enum('status', ['active', 'invited', 'disabled']).notNull(),
  meta: t.json('meta'),                // jsonb in pg, json in mariadb
  createdAt: t.timestamp('created_at').notNull().defaultNow(),
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
}, (cols) => [t.unique('users_email_uq').on(cols.email)]);
```

Available builders: `id`, `uuidRef`, `text`, `varchar`, `integer`, `bigint`, `boolean`, `timestamp` (UTC, millisecond precision), `json`, `enum` (emulated with `varchar` + check where native enums are unavailable), `bytes`, `decimal`, `index`, `unique`, `foreignKey`.

The dialect is fixed when `@mjolnir/db/dsl` (and `@mjolnir/db/sql`, the admin helpers) are first imported, from `process.env.DB_DRIVER`. The entry points read their generated `.env` inside `main()`, after every import has evaluated, so each one (`packages/db/src/cli.ts`, `apps/api/src/main.ts`, `apps/api/src/worker.ts`) imports a side-effect `./preload.js` first. It copies `DB_DRIVER` from its `.env` into `process.env` through `useDbDriverFrom()` (`@mjolnir/db/driver`); the file wins over the ambient environment. After loading the configuration, `assertDbDriver()` stops the process if the loaded definitions belong to the other dialect. `packages/db/test/driver.test.ts` checks that the preload is the first import of every entry point. Test runners and CI set `DB_DRIVER` in the environment instead.

Rules for **shared** code (`packages/db`, `apps/api/src/modules/*`):

- MUST NOT use `jsonb` operators, arrays, `RETURNING` on `UPDATE`/`DELETE`, `ON CONFLICT … RETURNING`, `LISTEN/NOTIFY`, advisory locks, CTE-with-data-modification, `ILIKE`, or any pg-only function. Use `sql` fragments only through helpers in `packages/db/src/sql/` that provide both dialects (`ilike()`, `jsonGet()`, `nowUtc()`, `upsert()`).
- Inserts that need the created row read it back by id (`id` is generated client-side as UUIDv7).
- Text search uses `LIKE` on normalized columns in the core; dialect-specific full-text search MAY be added inside dialect adapters.

Dialect-specific code lives in `packages/db/src/dialects/{postgres,mariadb}/` (connection, migration lock, queue implementation, event bus) and is selected once at boot.

### 7.2 Connections

- Postgres: `pg` `Pool` (`DB_POOL_MIN`/`DB_POOL_MAX`), `statement_timeout` 30 s, `application_name = mjolnir-<service>`.
- MariaDB: `mysql2` pool with `timezone: 'Z'`, `supportBigNumbers`, `dateStrings: false`.
- Every pool logs `acquire`/`timeout` events; `DB_LOG_QUERIES=true` logs SQL at `debug` with parameters redacted.
- Query timings are measured on every pool through a single `onQuery({ sql, durationMs, pool, rows })` hook in `DbRouter` (shared by `pg` and `mysql2`); queries slower than `perf.slow_query_ms` emit `db.slow_query` to the performance log (§17.5).

### 7.3 `DbRouter` (primary / read-only)

```ts
interface DbRouter {
  read: Db;                                    // read-only replica when configured, else primary
  write: Db;                                   // primary
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>; // always primary
  primary: Db;                                 // explicit escape hatch; usage must be justified in a comment
}
```

- Built with Drizzle `withReplicas()` when a read-only DSN exists (`DB_READONLY_URL` for the system DB; `db_readonly_url_enc` for a tenant), otherwise both members point to the primary pool.
- **Sticky primary:** `DbRouter.forRequest()` returns a `RequestDb` (same interface) whose first write flips `read` to the primary for the rest of that request, so read-after-write within a request never observes replica lag. Jobs get the same behaviour per job execution.
- Transactions always run on the primary. Inside `transaction(fn)`, `write` (and `read`, once sticky) resolve to the running transaction through `AsyncLocalStorage`, so `ctx.audit()` and nested repository calls join the caller's transaction without passing `tx` around. Repository functions that must read the freshest data (for example uniqueness checks before insert) use `ctx.db.write` explicitly.
- Health: `/health/ready` reports replica reachability separately; a failing replica degrades to primary reads with a warning (no restart needed).

### 7.4 `TenantDbManager`

- Owns one `DbRouter` per tenant, created lazily on first use, with a per-tenant pool (`DB_TENANT_POOL_MAX`) and an LRU of at most `TENANCY_MAX_TENANT_POOLS` open tenants; evicted pools drain and close.
- Decrypts DSNs on demand; never caches plaintext DSNs outside the pool config.
- Refuses to hand out a router for tenants whose `status` is not `active` (or `suspended` for platform read-only operations) or whose `schema_version` is below `REQUIRED_TENANT_SCHEMA_VERSION` (exported by `packages/db`), returning `503 tenant_unavailable`.
- In `single` mode it holds only the system tenant, backed by `DB_URL` / `DB_READONLY_URL`.

### 7.5 Tenant schema (present in every database)

The tables from `users` to `email_log` exist since Stage 2; the rest are added by the stage that owns them (`plan/`), and the list below is the target state.

| Table | Purpose / key columns |
|---|---|
| `users` | `id`, `email` (unique, lowercase), `email_verified_at`, `password_hash` (nullable while invited), `name`, `locale`, `timezone`, `status` (`active`,`invited`,`disabled`), `last_login_at`, `avatar_file_id` (FK `files`, `on delete set null`), timestamps |
| `roles` | `id`, `key` (unique, e.g. `owner`), `name`, `description`, `is_system` (seeded roles cannot be deleted) |
| `role_permissions` | `role_id`, `permission` (string from the catalog, §9.7) |
| `user_roles` | `user_id`, `role_id` |
| `invitations` | `id`, `email`, `role_id`, `token_hash`, `invited_by`, `expires_at`, `accepted_at` |
| `password_resets` | `id`, `user_id`, `token_hash`, `expires_at`, `used_at` |
| `api_keys` | `id`, `name`, `prefix` (display), `key_hash` (SHA-256), `scopes` json, `created_by`, `last_used_at`, `expires_at`, `revoked_at` |
| `mfa_methods` | `id`, `user_id`, `type` (`totp`,`email`,`whatsapp`), `secret_enc` (TOTP), `destination` (email or E.164), `verified_at`, `is_primary` |
| `mfa_challenges` | `id`, `user_id`, `method_id`, `code_hash`, `purpose` (`login`,`step_up`,`enroll`), `attempts`, `expires_at`, `consumed_at` |
| `mfa_recovery_codes` | `id`, `user_id`, `code_hash`, `used_at` |
| `settings` | `key`, `value` json, `updated_by`, `updated_at`; tenant-scoped settings (§11.4). In the system DB it also holds platform-scoped keys |
| `audit_log` | `id`, `actor_type` (`user`,`api_key`,`impersonation`,`system`), `actor_id`, `impersonator_id`, `action`, `entity_type`, `entity_id`, `before` json, `after` json, `ip`, `user_agent`, `request_id`, `created_at` — append-only (§11.3) |
| `files` | `id`, `storage_driver`, `storage_key`, `original_name`, `mime`, `size`, `sha256`, `visibility` (`private`,`public`), `owner_id`, `created_at`, `deleted_at` |
| `email_log` | `id`, `to`, `subject`, `template`, `locale`, `status` (`queued`,`sent`,`failed`), `provider_message_id`, `error`, `created_at`, `sent_at` |
| `cron_overrides` | `key` PK, `enabled`, `schedule` (null = inherited), `timezone` (null = inherited), `next_run_at` (only with an own `schedule`), `updated_by`, `updated_at` — tenant layer of §12.6 |
| `scheduled_tasks` | `id`, `name`, `task_key`, `params` json, `schedule`, `timezone`, `enabled`, `next_run_at`, `last_run_at`, `last_status`, `created_by`, `updated_by`, `created_at`, `updated_at` — tenant routines (§12.6) |
| `tasks` | `id`, `task_key`, `name`, `params` json, `origin` (`manual`,`schedule`,`api`,`agent`), `scheduled_task_id`, `status` (`queued`,`running`,`succeeded`,`failed`,`cancelled`), `attempts`, `progress`, `progress_message`, `result` json, `result_file_id`, `error`, `requested_by`, `job_id`, `queued_at`, `started_at`, `finished_at` — one-off tasks (§12.6) |
| `cron_runs` | `id`, `key`, `origin` (`schedule`,`manual`), `scheduled_for`, `job_id`, `attempt`, `started_at`, `finished_at`, `status` (`running`,`succeeded`,`failed`), `error`, `worker_id` — cron history (§12.6) |
| `ai_interactions` | `id`, `kind` (`chat`,`vision`,`stt`,`tts`,`agent`,`test`), `task_key`, `task_id`, `conversation_id`, `provider`, `model`, `request` json (per `ai.store_payloads`), `response` json, `input_tokens`, `output_tokens`, `duration_ms`, `status` (`succeeded`,`failed`,`timeout`,`cancelled`), `error_code`, `error`, `rating` (`up`,`down`), `correction`, `comment`, `feedback_by`, `feedback_at`, `requested_by`, `created_at` — every AI call (§11.7) |
| `ai_lessons` | `id`, `task_key` (null = all), `trigger` (`failure`,`feedback`,`manual`), `summary`, `instruction`, `source_interaction_id`, `enabled`, `created_by`, `created_at`, `updated_at` — learned instructions injected into prompts (§11.7) |
| `content_translations` | `id`, `entity_type`, `entity_id`, `field`, `source_locale`, `target_locale`, `source_hash` (sha-256 of the source it was made from), `text`, `provider` (driver, or `human` for a review written from scratch), `status` (`machine`,`reviewed`), `reviewed_by`, `reviewed_at`, timestamps; unique (`entity_type`,`entity_id`,`field`,`target_locale`); indexes (`entity_type`,`field`,`target_locale`) for search and (`status`,`updated_at`) for the review queue. *Stale* is derived: `source_hash` ≠ hash of the current source (§15.4) |
| `channels` | `id`, `type` (`whatsapp`,`facebook`,`instagram`), `external_id` (phone number id / page id / IG account id), `external_platform_id` (WABA id / business account id), `name`, `picture`, `access_token_enc` (AAD `channels\|access_token_enc\|<id>`, §14.4), `status` (`active`,`needs_reauth`,`disabled`), `mfa_sender` bool, timestamps (§13) |
| `contacts` | `id`, `name`, `picture`, `source_locale` (the contact's locale, set by detection on inbound messages, §15.4), `timezone`, `notes` + `notes_locale` (translatable, §15.4), timestamps |
| `contact_identities` | `id`, `contact_id`, `channel_id`, `external_contact_id` (WA id, PSID, IGSID), `external_platform_id`, unique per (`channel_id`,`external_contact_id`), `created_at` |
| `conversations` | `id`, `contact_id`, `channel_id`, `status` (`open`,`closed`), `assigned_to_id`, `last_message_at`, `window_expires_at`, `unread_count`, unique per (`contact_id`,`channel_id`), timestamps |
| `messages` | `id`, `conversation_id`, `direction` (`inbound`,`outbound`), `type` (`text`,`image`,`video`,`audio`,`document`,`sticker`,`location`,`template`,`interactive`,`reaction`,`unsupported`), `body` + `body_locale` (translatable, §15.4), `payload` json, `external_id`, `status` (`queued`,`sent`,`delivered`,`read`,`failed`), `error_message`, `idempotency_key`, `received_at`, timestamps |
| `message_attachments` | `id`, `message_id`, `type` (`image`,`video`,`audio`,`document`), `mime_type`, `size`, `url`, `created_at` |
| `wa_templates` | `id`, `channel_id`, `name`, `language_code`, `status` (`approved`,`rejected`,`pending`,`disabled`,`paused`), `category`, `parameter_count`, `external_id`, unique per (`channel_id`,`name`,`language_code`), timestamps |

**Cleft Care EMR tables** (product `docs/product/DATA-MODEL.md`; plan stages 14–18; files `packages/db/src/schema/tenant/emr-*.ts`). Every clinical row carries `organization_id` (directly or through its patient, round or case) and is filtered by the org scope (`apps/api/src/lib/org-scope.ts`); organizations are rows, not tenants.

| Group | Tables |
|---|---|
| Organizations (14) | `organizations` (kind `local`/`partner`, `mrn_prefix` unique, `city_municipality_code`), `organization_links` (partner → local), `organization_members`, `user_specialties`, `catalog_entries` (`catalog`, `code`, `organization_id` null = global, `labels` json, `meta` json), `icd10_codes` (ICD-10-CM FY2027, `description_es` from CIE-10-ES 2026, `program_subset`, `search_text` = folded code + both descriptions, `docs/standards/icd10cm/README.md`) |
| Patients (15) | `patients` (names, birth date, address ISO 3166-2, support flags, candidacy, translatable notes), `patient_identifiers`, `patient_contacts` (HL7 RoleCode, legal guardian, WhatsApp, `whatsapp_opted_out_at`), `patient_conditions` (ICD-10, translatable notes), `patient_allergies`, `candidacy_events`, `external_providers`, `next_steps`, `clinical_notes` (translatable body; `specialty_code = other` with `specialist_name`/`specialty_label` for "Other specialties"), `observations` (LOINC), `prescriptions`, `studies`, `patient_media`, `consents`, `saved_lists` |
| Rounds (16) | `surgery_rounds`, `round_procedure_durations`, `round_stations` (`chart_section`: section the station opens in Screening, null = derived from the code), `round_candidates`, `screening_visits` (`card_code`: QR card of the round, unique per round, case-sensitive), `screening_station_events` (finished = station covered), `surgery_cases` (`planned_start` recomputed on every move, `cleared_at`/`cleared_by`), `surgery_case_procedures`, `round_documents` |
| Post-op (17) | `operative_notes`, `pacu_notes`, `followup_rules`, `review_days`, `review_day_patients`, `protocol_steps` (null organization = ACPA default) |
| WhatsApp (18) | `emr_wa_senders` (rate limit, encrypted `auth_state`), `emr_wa_templates`, `emr_wa_template_variants`, `emr_wa_campaigns`, `emr_wa_messages`, `emr_wa_inbound` — prefixed `emr_wa_` because the Meta integration owns `wa_templates` |

### 7.6 Platform schema (system DB only)

The tables from `tenants` to `events` exist since Stage 2; `cron_schedules`, `tenant_cron_state`, `channel_routes`, `webhook_events` and `jobs` are added by their stages.

| Table | Purpose / key columns |
|---|---|
| `tenants` | `id`, `slug` (unique), `name`, `status` (`provisioning`,`active`,`suspended`,`deleting`,`deleted`), `db_mode` (`managed`,`external`), `db_url_enc`, `db_readonly_url_enc`, `schema_version`, `default_locale`, `owner_email`, `is_system`, `created_at`, `suspended_at`, `deleted_at` |
| `tenant_migration_runs` | `id`, `tenant_id`, `kind` (`provision`,`migrate`,`deprovision`), `step`, `from_version`, `to_version`, `status`, `error`, `started_at`, `finished_at` |
| `sessions` | `id`, `token_hash`, `tenant_id`, `user_id` (nullable for impersonation), `impersonator_user_id`, `role_key` (impersonation), `state` (`active`,`pending_mfa`), `mfa_verified_at`, `created_at`, `last_seen_at`, `idle_expires_at`, `absolute_expires_at`, `ip`, `user_agent`, `reason` — used by the `sql` `SessionStore` |
| `auth_attempts` | `id`, `tenant_id`, `subject` (`email:<hash>` or `ip:<addr>`), `attempts`, `locked_until`, `updated_at` |
| `impersonation_sessions` | `id`, `platform_user_id`, `tenant_id`, `session_id`, `role_key`, `reason`, `started_at`, `ended_at`, `end_reason` |
| `channel_routes` | `id`, `tenant_id`, `external_id` (phone number id, page id, IG account id; unique), `external_platform_id` (WABA id, business account id), `tenant_channel_id` (the channel's id in the tenant DB), `created_at` |
| `webhook_events` | `id`, `provider`, `external_event_id`, `tenant_id`, `created_at`; unique (`provider`,`external_event_id`) — dedupe only, payload goes to the job |
| `encryption_keys` | `kid`, `created_at`, `retired_at`, `rotated_by` — metadata; key material lives only in configuration |
| `cache_entries` | `key`, `value` blob, `expires_at` — `sql` `CacheStore` |
| `rate_limits` | `key`, `count`, `window_start` — `sql` `RateLimitStore` |
| `locks` | `name`, `owner`, `expires_at` — `sql` `LockProvider` |
| `events` | `id`, `topic`, `payload` json, `created_at` — polling `EventBus` |
| `cron_schedules` | `key` PK, `scope` (`platform`,`tenant`), `enabled`, `schedule` (null = code default), `timezone`, `tenant_adjustable`, `orphaned`, `next_run_at`, `last_run_at`, `updated_by`, `updated_at` — platform layer of §12.6 |
| `tenant_cron_state` | `tenant_id`, `key`, `last_run_at`, `last_status`; unique (`tenant_id`, `key`) — derived state for the platform view only, no tenant data |
| `jobs` | SQL queue (MariaDB) with a `run_at` column for delayed jobs — pg-boss creates its own `pgboss` schema on Postgres |

### 7.7 Conventions

- Primary keys are UUIDv7 generated in the application (`uuid` package, `v7()`), so inserts never need `RETURNING`.
- Timestamps are UTC, named `*_at`; every table has `created_at`; mutable tables have `updated_at` maintained by the repository layer.
- Soft delete only where the spec says so (`files`, `tenants`); everything else hard-deletes with an audit entry.
- Money and quantities use `decimal`, never floats.
- Column and table names are `snake_case`; TypeScript properties are `camelCase` (Drizzle mapping).
- Repositories return plain objects typed by `packages/schemas` DTOs, never Drizzle row types, to keep the API surface independent of the ORM.

---

## 8. Migrations & deployment

### 8.1 Layout

```
packages/db/migrations/
├── postgres/
│   ├── tenant/   0000_init.sql … (drizzle-kit numbering, plus meta/ journal)
│   └── system/   0000_init.sql …
└── mariadb/
    ├── tenant/
    └── system/
```

Migrations are generated by drizzle-kit from the schema groups (`pnpm db:generate:tenant`, `pnpm db:generate:system`) for the dialect in `DB_DRIVER`, then reviewed and committed. Both dialect folders MUST reach the same schema version; CI fails when they diverge (§18.5).

### 8.2 Commands

| Command | Effect |
|---|---|
| `pnpm db:generate:tenant` / `pnpm db:generate:system` | Generate a migration for the current dialect from the schema group. |
| `pnpm db:migrate:system` | Apply `tenant` then `system` migrations to the system DB. |
| `pnpm db:migrate:tenants [--tenant <slug>] [--concurrency N]` | Apply `tenant` migrations to every active tenant (or one), recording `tenant_migration_runs`. |
| `pnpm db:status` | Print the schema version of the system DB and of each tenant, and the required version. |
| `pnpm seed` | Idempotent seed (roles, permissions, settings defaults, system tenant, first owner). |

### 8.3 Locking and versioning

- A migration run takes a dialect-native lock (`pg_advisory_lock` / `GET_LOCK`) implemented inside `packages/db/src/dialects/*` so that concurrent deploys cannot interleave.
- `packages/db` exports `REQUIRED_TENANT_SCHEMA_VERSION` (the last committed tenant migration). `TenantDbManager` refuses tenants below it (§7.4). `tenants.schema_version` is updated after each successful run.
- The API and worker log a warning at boot when any active tenant is behind; `/health/ready` stays green (tenants are gated individually).

### 8.4 Expand / contract

Schema changes are backwards compatible with the previous release: add columns nullable or with defaults, backfill in a job, switch code, then drop in a later release. Renames are two migrations. Destructive migrations require a note in the migration file header and a runbook entry.

Reference data that ships with a schema change (releases migrate, they do not seed) is backfilled by the migrator right after the migrations of each database (`migrateSystem`, `migrateTenantDatabase`), through idempotent functions of the seed that do nothing once applied. Today: `backfillIcd10Spanish` (`packages/db/src/seed/emr.ts`) fills `icd10_codes.description_es` and `search_text` on rows whose `search_text` is empty; `seedRoles` (`packages/db/src/seed/roles.ts`) creates a seeded role that did not exist yet (e.g. `screening`) and adds the permissions a seeded role gained, never removing anything.

### 8.5 Deployment order

1. Build images (`api` and `panel`), non-root, read-only filesystem except `LOG_DIR` and temp.
2. Run `pnpm db:migrate:system` once from a job/init container.
3. Deploy the new `api` and `worker`.
4. Run `pnpm db:migrate:tenants` (tenants are gated until migrated; large fleets migrate in batches with `--concurrency`).
5. Deploy the panel build.

Rollback is code-only; migrations are never rolled back automatically.

Automated (pilot host, Virtualmin, no containers): `.github/workflows/cd.yml` runs the CI workflow, builds the API bundle and the panel on the runner and uploads the release over SSH; `deploy/release.sh` on the host runs the steps above in order: installs the workspace, migrates the system database, switches the `current` release and reloads the api and worker with PM2 (`deploy/ecosystem.config.cjs`), migrates the tenant databases, then points the Apache docroot at the panel build. Building and packaging (`deploy/package.sh`) and shipping (`deploy/ship.sh`) are scripts shared with `script/local-release.sh`, which rehearses the release on a Docker replica of the host (`deploy/local/`: Debian 13, Apache with the panel `.htaccess`, PM2, MariaDB, SSH) and runs `deploy/smoke.mjs` before `production` is pushed. The images above remain the container option. Runbook: `docs/runbooks/deploy-production.md`. Local rehearsal: `docs/runbooks/local-release.md`.

---

## 9. Authentication, MFA & authorization

### 9.1 Sessions

- Opaque token: 32 random bytes, base64url. The cookie holds the token; the store holds `SHA-256(token)`.
- Cookie: name `sid_<slug>` (`__Host-sid_<slug>` when served over HTTPS), `HttpOnly`, `Secure` (except plain-http local development), `SameSite=Lax`, `Path=/`, no `Domain`. One cookie per tenant allows a platform session and a tenant session in the same browser.
- Timeouts: idle `platform.security.session_idle_minutes`, absolute `platform.security.session_absolute_hours` (platform settings, read per request); `last_seen_at` is written at most once per minute.
- The session id is regenerated at login, after MFA completion and after any privilege change (role change, password change). Password change and MFA reset revoke every other session of the user.
- `SessionStore` (§12.2) keeps sessions in Redis when available, otherwise in the `sessions` table of the system DB. Sessions are platform data (they reference `tenant_id`), which lets the platform revoke all sessions of a tenant on suspension.
- States: `active` and `pending_mfa`. A `pending_mfa` session may call only `/auth/mfa/*`, `/auth/logout` and `/auth/me` (the panel needs the method list to render the challenge); anything else answers `403` with `code = mfa_required`.

### 9.2 Login

`POST /auth/login { email, password }` with the tenant hint. Argon2id verification (§14.3) runs even when the user does not exist (constant-time behaviour with a dummy hash). Throttling (§9.8) is checked before verification. On success: if the user has a verified MFA method, the session is `pending_mfa` and the response lists the available methods; otherwise `active`. A password login alone never sets `mfa_verified_at`: it does not count as a step-up (§9.5).

### 9.3 Invitations, verification and password reset

- Users are created by invitation (`users.write`). The invitation email carries a single-use token (`token_hash` stored), valid 7 days, bound to the tenant id in the signed link. Accepting sets the password, marks `email_verified_at`, and activates the user.
- Password reset: `POST /auth/password/forgot { email }` always returns 202; a single-use token valid 60 minutes is emailed when the user exists. Reset revokes all sessions.
- Email changes require re-verification of the new address.

### 9.4 MFA

Methods (a user may enrol several, one is primary):

| Method | Enrolment | Verification |
|---|---|---|
| `totp` | Server generates a secret (encrypted at rest), returns the `otpauth://` URI as a QR code and as a manual key; the user confirms with one code. RFC 6238, 30 s, 6 digits, ±1 step, replay rejected by storing the last accepted time step (`mfa_methods.last_used_step`). | Code from the authenticator app. |
| `email` | Destination is the user's verified email. Enrolment confirmed by entering a code sent to it. | 6-digit code, 10 min validity, 5 attempts, hashed at rest, one active challenge per purpose. |
| `whatsapp` | Destination is an E.164 number verified by a code sent through WhatsApp. Available only when the tenant has a `channels` row with `mfa_sender = true` and `status = active`, or when the tenant setting `security.mfa_whatsapp_fallback_to_platform` (default `true`) allows using the system tenant's MFA sender. Messages use a Meta *authentication* template with an OTP button (§13.6). | Same challenge rules as `email`. |
| Recovery codes | 10 codes generated at first enrolment, shown once, stored hashed, each usable once; regenerable. | A code consumes itself and is audited. |

WhatsApp delivery goes through the `MfaSender` interface (`send(destination, code, locale)`) declared in the auth module. The implementation backed by a `channels` row arrives with the messaging integration (§13.6); until a sender exists the auth module registers a `NotConfigured` sender, the method is hidden in the panel, and enrolment answers `409` with `code = mfa_sender_unavailable`.

Policy (tenant setting `security.mfa_policy`): `optional` (default), `required_admins` (users holding any role with `roles.manage` or `users.write`), `required_all`. Users who fall under a policy without a verified method get an `active` session but every route outside `/auth/mfa/*`, `/auth/logout` and `/auth/me` answers `403` with `code = mfa_enrollment_required` until a method is verified; `GET /auth/me` reports `mfa.enrollmentRequired = true` and the panel routes them to the enrolment screen. Removing the last verified method under a forcing policy answers `409`. The policy is read through `CacheStore` (30 s).

Challenge flow: `POST /auth/mfa/challenge { methodId }` (creates/sends), `POST /auth/mfa/verify { methodId, code }` → session becomes `active`, `mfa_verified_at = now`. Rate limits apply per user and per session.

### 9.5 Step-up

Sensitive actions call `ctx.requireStepUp(maxAgeMinutes = 5)`: if the session's `mfa_verified_at` is null or older than the window, the API answers `403` with `code = step_up_required`; the panel's `StepUpProvider` opens the dialog and retries the request. Users with a verified MFA method confirm with a code (`/auth/mfa/challenge` + `/auth/mfa/verify`); users without one re-enter their password (`POST /auth/reauth { password }`, which regenerates the session id). Both set `mfa_verified_at = now`. API keys and impersonation sessions cannot step up (`403 forbidden`). Actions requiring step-up: changing password/email, managing MFA methods, creating/revoking API keys, changing SMTP or storage settings (tenant `email.smtp.*`, `files.*`; platform `platform.smtp.*`, `platform.storage.*`), saving any platform credential (`platform.*` secret settings, §5.3), managing channels, impersonating, deprovisioning tenants, rotating encryption keys, saving AI provider credentials (`ai.provider_credentials`, `ai.speech_credentials`, §11.7), saving the translation provider's credentials or endpoint (`translation.provider_credentials`, `translation.provider_base_url`, §15.4).

### 9.6 API keys

- Format: `<SECURITY_API_KEY_PREFIX>_<slug>_<secret>` where `secret` is 32 base62 characters. The slug is a routing hint only.
- Stored: `prefix` = first 8 characters of the secret (for display), `key_hash` = SHA-256 of the full key. Lookup by hash, then verify tenant.
- Sent as `Authorization: Bearer <key>`. Never accepted in query strings.
- `scopes` are permission strings from the catalog; a key can never hold permissions its creator lacks. Keys are tenant principals (`actor_type = api_key`), never platform principals.
- Optional `expires_at`; `last_used_at` updated at most once per minute; revocation is immediate (registry cache invalidated).

### 9.7 RBAC and the permission catalog

The catalog is code (`packages/schemas/src/permissions.ts`), exported to the panel for UI and to the seed for defaults:

```
users.read  users.write  roles.manage  apikeys.manage  audit.read
settings.read  settings.write  files.read  files.write  email.manage
jobs.read  jobs.manage  translations.review  ai.use  ai.manage
channels.manage  inbox.read  inbox.write
platform.tenants.read  platform.tenants.write  platform.tenants.provision
platform.tenants.delete  platform.tenants.impersonate  platform.settings.write
platform.jobs.manage  platform.migrations.run
```

Cleft Care EMR adds 17 tenant permissions (plan `14-emr-foundation.md`, EMR roles there):

```
organizations.manage  orgs.all  catalogs.manage  patients.read  patients.write  patients.delete
clinical.write  rounds.read  rounds.manage  screening.run  screening.record
screening.supervise  planning.manage  postop.write  reports.read  whatsapp.send
whatsapp.manage
```

- `patients.delete` (soft delete of a patient, e.g. a duplicate): `owner`, `admin`, `org_admin` and `super_admin` only; `patients.write` no longer deletes.
- `screening.record` (seeded role `screening`, plan `16-emr-rounds.md` "Screening section"): notes and vital signs of any specialty tab, and "Other specialties", while the patient has a screening visit in a round that is not closed, also after Approve/Hold (the stations still missing keep being filled in; the dashboard shows "Approved · N stations missing"). The screening station is chosen per device, not per user (volunteers often share one account), so the grant is not tied to a station. Prescriptions and studies keep the specialty rule. `screening.supervise`: the Supervisor station (card relink, and marking any station of a patient covered or pending: `PUT /v1/screening-visits/:id/station-state`).

- `platform.*` permissions can be granted only to roles of the system tenant and are ignored elsewhere.
- Seeded roles per tenant: `owner` (all non-platform permissions, cannot be deleted or stripped from the last owner), `admin`, `member`, `viewer`. The system tenant also seeds `platform_admin` (all `platform.*` permissions). `jobs.manage`, `ai.use` and `ai.manage` are seeded to `owner` and `admin`; `member` and `viewer` receive neither.
- Route handlers declare permissions statically: `{ config: { permission: 'users.write' } }`; the auth plugin enforces them before the handler runs. Handlers MAY refine with `ctx.can()` for row-level rules.
- Permissions of a principal are computed at request time from `user_roles` → `role_permissions` (cached per tenant for 30 s in `CacheStore`, invalidated on role changes), from `api_keys.scopes`, or from the impersonation `role_key`.

### 9.8 Login throttling

`auth_attempts` (or the `RateLimitStore` when Redis exists) counts failures per `email` hash and per IP within a tenant. After `platform.security.login_max_attempts` failures the subject is locked for `platform.security.login_lock_minutes`; the response is the same generic `401 invalid_credentials` plus a `Retry-After` header when locked. Successful login resets the counter. Attempts are audited at `warn` level.

---

## 10. API conventions

### 10.1 Route scopes

| Prefix | Auth | Tenant hint | Notes |
|---|---|---|---|
| `/health/live`, `/health/ready` | none | no | Process and dependency health |
| `/auth/*` | session (partly anonymous) | required | Login, logout, MFA, password, `me` |
| `/v1/*` | session or API key | required | Tenant-scoped resources; every route declares a `permission`, or `session: true` for routes any signed-in user may call (`/v1/client-errors`, `/v1/client-perf`) |
| `/platform/*` | session of the system tenant with `platform.*` permission | must be system tenant | Mounted only in `multi` mode |
| `/webhooks/*` | provider signature | resolved from payload | Meta webhooks |
| `/files/*` | signed URL | embedded | Serving for the `local` driver and thumbnails |
| `/public/config` | none | optional | Non-secret bootstrap for the panel login screen |
| `/docs` | `settings.read` in production, open in development | required | OpenAPI UI |
| `/metrics` | bearer token (`LOG_METRICS_TOKEN`) | no | Prometheus scrape endpoint (§17.4); not registered when the token is empty |

### 10.2 Schemas

Every route declares `body`, `querystring`, `params` and `response` schemas with TypeBox from `packages/schemas`. Fastify validates inputs (Ajv, `removeAdditional: false`, `allErrors: true`, `coerceTypes: 'array'` so query and path strings become the declared numbers, booleans and arrays; bodies are JSON and arrive typed) and serializes outputs from the response schema (unknown properties are dropped, which prevents accidental leaks). Schemas shared by several routes carry an `$id`, are registered once with `app.addSchema()` and referenced through `ref()` (`apps/api/src/lib/schemas.ts`), so they appear as named components in the OpenAPI document instead of being inlined. The OpenAPI document is produced by `@fastify/swagger` and written by `pnpm openapi:emit` to `packages/api-client/openapi.json`, from which `openapi-typescript` generates the client types. `pnpm openapi:emit` always builds the app in `multi` mode (the `/v1/ai/*` routes are always mounted) so `/platform/*` and `/v1/ai/*` are part of the document whatever the local configuration. Request bodies of the platform routes live in `packages/schemas/src/platform.ts` and are shared with the panel forms.

### 10.3 Errors

RFC 9457 Problem Details, `Content-Type: application/problem+json`:

```json
{ "type": "https://mjolnir.dev/problems/validation", "title": "Validation failed", "status": 422,
  "code": "validation_failed", "detail": "…localized…", "instance": "/v1/users", "requestId": "…",
  "errors": [{ "path": "/body/email", "code": "format", "message": "…localized…" }] }
```

`code` is stable and machine-readable and `type` is always `https://mjolnir.dev/problems/<code>` (a documentation URL, not dereferenced). `title` is localized from the request locale (`Accept-Language`, or the session's locale) through the `errors` catalog, keyed by `code`; `detail` is localized where the module supplies one. Schema validation failures answer `422 validation_failed` with one `errors[]` entry per failing property (`path` is a JSON pointer prefixed by the part: `/body/email`, `/querystring/limit`; `code` is the Ajv keyword). Malformed JSON and unknown content types answer `400 bad_request` and `415 unsupported_media_type`. Unexpected errors return `500 internal_error` without internals; the full error goes to the logs with the `requestId`.

### 10.4 Pagination, filtering, sorting

Cursor pagination: `?limit=50&cursor=<opaque>`; responses `{ items, nextCursor }`. Cursors are base64url of the sort key + id, signed with `SECURITY_STATE_SECRET` to prevent tampering. Filters are explicit query parameters validated by schema; sorting is `?sort=field,-other` restricted to a per-route allowlist.

### 10.5 Headers

- `X-Request-Id` accepted (max 64 chars, alphanumeric and `-`) and echoed.
- `X-Tenant` slug hint (§6.3).
- `X-Requested-With: mjolnir` required on every state-changing request from the panel (CSRF, §14.2).
- `Retry-After` on 429 and locked logins.
- `Idempotency-Key` accepted on `POST` routes that create side effects outside the database (messages); stored for 24 h in `CacheStore`.

### 10.6 Versioning and deprecation

`/v1` is the only version. Breaking changes require `/v2` routes side by side and a deprecation header on `/v1` for at least one release.

---

## 11. Core modules

Each module lives in `apps/api/src/modules/<name>/` and, when it has UI, `apps/adminpanel/src/features/<name>/`.

### 11.1 Users

CRUD under `/v1/users`, invitations (`/v1/invitations`), role assignment, disable/enable, force logout (`POST /v1/users/:id/logout`), the user's active sessions (`GET /v1/users/:id/sessions`, one row per device with browser, IP, sign-in and last activity) and signing out one of them (`DELETE /v1/users/:id/sessions/:sessionId`, audited as `users.session_revoke`; a session of another user or tenant is `404`) — all with `users.write` —, per-user locale and timezone, profile self-service under `/auth/me`. The last `owner` cannot be disabled or demoted.

**Direct creation and administrator passwords.** Besides inviting, an administrator can create an account directly: `POST /v1/users` (`email`, `name`, `password`, role keys in `roles`) creates an `active` user who signs in right away; no email is sent and the email is not marked verified. A pending invitation for the same address is deleted in the same transaction (audited as `invitations.delete`); an existing user is `409`. `PUT /v1/users/:id/password` sets another user's password and revokes every session of that user (the caller's own session survives when they set their own). Both need `users.write` **and a step-up** (§9.3, `step_up_required` otherwise), check the password policy (§14.3, `422 password_policy`) and are audited as `users.create` / `users.password.set` (no password or hash in the entry). The user is looked up before the step-up check, so another tenant's id is `404`.

**Avatars.** `PUT /v1/users/:id/avatar` (multipart `file`, `users.write`) and `PUT /auth/me/avatar` (the caller's own, any session) accept PNG, JPEG, GIF or WebP by magic bytes (SVG is refused), bounded by the upload limit of §11.5; the image is cropped to a 512×512 square, re-encoded as WebP (first frame, metadata dropped) and stored as a `private` file owned by the uploader. The user is looked up before the body is read, so another tenant's id is `404`. `DELETE` on either path removes it. Replacing or removing an avatar soft-deletes the previous file in the same transaction, audited as `users.avatar.update`/`users.avatar.remove`. Users (`/v1/users`, `/auth/me`) expose `avatarUrl`: a signed, short-lived URL (`platform.storage.signed_url_ttl_seconds`) or `null`; the panel falls back to initials when it is missing or expired.

### 11.2 Roles

CRUD under `/v1/roles` (reads need `users.read` so the users screen can show role names; writes need `roles.manage`); permission matrix editor in the panel; `is_system` roles are read-only except for `admin`, `member`, `viewer` permission edits and cannot be deleted. Deleting a custom role held by any user answers `409` with `code = role_in_use`; deleting one removes its pending invitations. Unknown permissions, and `platform.*` permissions outside the system tenant, answer `422` with `code = invalid_permission`. Every change invalidates the permission cache and is audited with `before`/`after`.

### 11.3 Audit log

- `ctx.audit({ action, entityType, entityId, before, after })` writes one `audit_log` row in the same transaction as the mutation when one is open, otherwise immediately.
- Append-only: no update/delete routes; the database role used by the API MAY be denied `UPDATE`/`DELETE` on the table in production (documented in the deployment runbook).
- Retention: the tenant cron `audit.retention` (daily, §12.6) exports rows older than the tenant setting `audit.retention_days` (default 365) to storage as JSON lines and deletes them. The export (`exportExpiredAudit`, module `audit`) is the **single sanctioned delete** on `audit_log`: it writes one object per month, `audit/<yyyy>-<mm>.jsonl`, rewriting the month file when a later run adds rows to the same month (`overwrite: true`, the only place that flag is used), and deletes the exported rows in the same transaction. On-demand exports of a date range are the task type `audit.export` (§12.6).
- `GET /v1/audit` supports filtering by actor, action, entity and date range (`audit.read`). `action`, `entityType` and `entityId` match case-insensitive fragments (dialect `ilike` helper, wildcards escaped); `actorType`/`actorId` are exact. Platform actions are written to the system DB's `audit_log`; impersonated actions are written to the tenant's log with `impersonator_id` set.

### 11.4 Settings registry

Settings are declared in code (`packages/schemas/src/settings.ts`):

```ts
defineSetting({ key: 'security.mfa_policy', scope: 'tenant', schema: Type.Union([...]), default: 'optional',
  secret: false, permission: 'settings.write', group: 'security', restartRequired: false });
```

- Scopes: `platform` (system DB only, editable with `platform.settings.write`) and `tenant` (every tenant, `settings.write`). In the system tenant, `platform`-scoped settings (and platform crons, §12.6) are administered through `/v1/*` by users holding the corresponding `platform.*` permission, so they are manageable in `single` mode without mounting `/platform/*`.
- Values are stored in `settings` as JSON, validated by the declared schema on write; `secret: true` values are encrypted with `packages/crypto` and returned masked by the API.
- The panel renders the settings pages from the registry (groups, labels and help texts come from i18n keys `settings.<key>.label|help`).
- Reads go through `ctx.settings.get(key)` with the per-tenant cache; changes invalidate the cache and are audited (secrets audited as `[redacted]`). Performance thresholds (`perf.*`) are additionally exposed through a process-level snapshot refreshed within 60 s and immediately in the process that wrote the setting (§17.5).
- API shape: `GET /v1/settings` returns every registered key of the scope of the caller with `value`, `isDefault` (no stored row) and `readonly` (a value the server maintains, e.g. `email.smtp.verified_at`); `PUT /v1/settings/:key` validates against the declared schema and audits `before`/`after`; `DELETE /v1/settings/:key` removes the stored row so the code default applies again. Server-maintained values are written through `writeSystemSetting()` (bypasses `readonly`, still audited); clients get `settings_readonly` (409) on them.
- Day-one keys: `general.name`, `general.default_locale`, `general.timezone`, `general.date_format`, `general.time_format` (§16.5), `security.mfa_policy`, `security.impersonation_enabled`, `security.support_access_role`, `security.impersonation_max_minutes`, `security.mfa_whatsapp_fallback_to_platform`, `email.smtp.*` (host, port, secure, user, password, from_email, from_name), `email.fallback_to_platform`, `files.max_upload_mb` (bounded by `platform.storage.max_upload_mb`), `audit.retention_days`, `translation.provider` (`inherit` · `none` · `libretranslate` · `deepl` · `llm`, default `inherit`), `translation.provider_base_url`, `translation.provider_credentials` (secret, step-up), `translation.provider_model`, `translation.mode` (`off` · `on_demand` · `eager`, default `on_demand`), `translation.target_locales`, `translation.glossary`, `translation.allowed_entities` (default `["*"]`) (Stage 11, §15.4), `inbox.auto_assign`; `jobs.history_retention_days` (30), `jobs.tenant_max_scheduled_tasks` (20), `jobs.tenant_min_interval_minutes` (5) (platform, Stage 5, §12.6); `perf.slow_query_ms` (500), `perf.slow_request_ms` (2000), `perf.slow_job_ms` (60000), `perf.slow_page_ms` (3000), `perf.slow_outbound_ms` (5000), `perf.ai_slow_ms` (20000), `perf.ai_max_tokens` (8000) (platform, group `performance`, Stage 4, §17.5); `ai.*` (tenant, group `ai`, Stage 12, §11.7).
- Platform configuration (§5.3 "Moved to platform settings"): `platform.*` keys declared from `RUNTIME_SETTINGS` in `packages/schemas`, groups `platform_general`, `platform_security`, `platform_storage`, `platform_email`, `platform_meta`, `platform_translation`, `platform_ai`, `platform_logging`, writable with `platform.settings.write` in the system tenant. They are never seeded (no row = registry default; a row = an operator's choice). The API and the worker expose them as `config.<OLD_KEY>` getters over a snapshot of the system database (`apps/api/src/lib/platform-config.ts`: loaded before the server is built, refreshed every 60 s, on `platform:settings`, and synchronously by the process that saved the value), so consumers read them at the time of use; only the storage connection keys are `restartRequired`.

### 11.5 Files & media

```ts
interface StorageDriver {
  put(key: string, body: Readable | Buffer, opts: { contentType: string; size?: number; overwrite?: boolean }): Promise<void>; // overwrite defaults to false: ObjectExistsError when the key is taken
  get(key: string): Promise<Readable>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  signedUrl(key: string, opts: { expiresInSeconds: number; disposition?: 'inline' | 'attachment' }): Promise<string>;
}
```

- Drivers: `s3` (AWS SDK v3; works with AWS, MinIO, Cloudflare R2 through `platform.storage.s3_endpoint`/`platform.storage.s3_force_path_style`; signed URLs are pre-signed GETs) and `local` (root `platform.storage.local_root`, a relative path resolved against the repository root like `LOG_DIR`; keys resolved under `<root>/t/<tenantId>/`; path traversal rejected by realpath check; signed URLs are `/files/<token>` served by the API with `Content-Disposition` and streaming).
- Keys: `t/<tenantId>/<yyyy>/<mm>/<fileId>/<sanitized-name>`. The tenant prefix is applied by the `ctx.storage` wrapper, never by callers. Signed local URLs are `/files/<token>` (opaque HMAC token carrying key, expiry and disposition; the route accepts params up to 1024 characters, `maxParamLength`).
- Upload: multipart through `@fastify/multipart` with limits from settings; validation by magic bytes (`file-type`) against a MIME allowlist; images re-encoded with `sharp` (strips metadata); SVG/HTML/PDF always served as `attachment`; `sha256` stored for dedupe. Dedupe keeps one `files` row per upload but points a repeated upload at the existing object (`storage_key` shared); the object is purged only when its last row is purged.
- Access: `files.read`/`files.write`; `visibility = public` files get long-lived URLs; private files get short signed URLs. Deleting is soft (30 days) then a cron purges storage.

### 11.6 Email

- Transport: Nodemailer SMTP. Tenant SMTP from settings `email.smtp.*` (password encrypted); platform SMTP from `SMTP_*`.
- Selection: a tenant email uses the tenant SMTP when configured and verified; otherwise, if `email.fallback_to_platform` (tenant setting, default `true`) **and** the platform setting `platform.smtp.tenant_fallback` are both `true`, it uses the platform SMTP; otherwise the send fails with `email_not_configured`. Platform emails (tenant owner invitations, platform alerts) always use the platform SMTP.
- "Send test email" action in the panel (`email.manage`, step-up; body `TestEmailBody` from `packages/schemas`) always goes through the tenant SMTP, never the fallback (it is what is being verified), fails with `email_not_configured` when `email.smtp.host` is unset and on success stores `email.smtp.verified_at` through `writeSystemSetting()` (§11.4). `verified_at` is `readonly` for clients and is reset to `null` by any write to `email.smtp.*`.
- Sends are jobs (`email.send`, `email` queue, retries) through the same `sendEmail()` service: invitations, password resets and every notification go through the queue; the email OTP of §9.4 and the test email of the settings page stay synchronous because the caller needs the outcome. Each attempt is recorded in `email_log`. Templates come from `packages/email-templates` (subjects and bodies from the `emails` catalog namespace), localized (§15.3), with a text alternative. Provider errors are logged; message bodies are not.

### 11.7 AI capabilities

**Scope and principle.** The platform can call AI providers for four capabilities: image analysis (vision), speech to text, text to speech and an agent chat that interprets a request and executes system task types. Everything is opt-in at three levels: the platform setting `platform.ai.enabled` (off: every `/v1/ai/*` route answers 404 and the panel section is hidden; live, no restart), `ai.enabled` per tenant, and `ai.features` per capability. Nothing calls a provider unless a user or a routine explicitly asks for it. Day one delivers configuration, testing and manual use; nothing in the core modules depends on AI. "Learning" means capture + feedback + lessons (below), not model training (roadmap, §20).

**Package `packages/ai`.** Provider interfaces:

```ts
interface ChatProvider { chat(input: { system: string; messages: ChatMessage[]; tools?: ToolSpec[]; maxTokens?: number; signal: AbortSignal }): Promise<{ message: ChatMessage; toolCalls?: ToolCall[]; usage: AiUsage; model: string }> }
interface VisionProvider { analyzeImage(input: { image: Buffer; mimeType: string; prompt: string; outputSchema?: TSchema; signal: AbortSignal }): Promise<{ text: string; data?: unknown; usage: AiUsage; model: string }> }
interface SpeechToTextProvider { transcribe(input: { audio: Buffer; mimeType: string; language?: string; signal: AbortSignal }): Promise<{ text: string; language: string; segments?: Segment[]; durationSeconds: number; usage: AiUsage; model: string }> }
interface TextToSpeechProvider { synthesize(input: { text: string; voice?: string; locale: string; format: 'mp3' | 'wav' | 'ogg'; signal: AbortSignal }): Promise<{ audio: Buffer; mimeType: string; usage: AiUsage; model: string }> }
interface AiUsage { inputTokens: number; outputTokens: number; durationMs: number; costUsd?: number }
```

Drivers: `none`, `openai-compatible` (chat and vision through chat completions with image parts; STT through `/audio/transcriptions`; TTS through `/audio/speech`; `platform.ai.speech_base_url` allows a speech server different from the chat server — covers OpenAI, Azure OpenAI, Ollama, vLLM, LM Studio, LocalAI and compatible whisper/TTS servers) and `anthropic` (Messages API with tool use; chat and vision only). Every driver declares `supports: { chat, vision, stt, tts, tools }`; the runner answers `422 ai_capability_unsupported` for anything the effective driver does not support. The factory `createAiProviders(platformConfig, tenantSettings)` resolves the platform `platform.ai.*` settings (§5.3) with the tenant override. All calls go through `safeFetch` (§14.5) with `platform.ai.timeout_ms` and `AI_ALLOW_HOSTS`; provider requests never contain tenant, user or entity identifiers (same rule as §15.4); the agent's answer to an executed tool call is only `{ status: 'queued' }`, never the task id. Self-hosted models are first-class for sensitive data: a model server on `localhost` or on an internal name only answers once the operator lists its host in `AI_ALLOW_HOSTS`, which no tenant setting can widen.

**Configuration.** Platform: the `AI_*` keys of §5.3. Tenant settings (registry group `ai`, `permission: 'ai.manage'`, §11.4): `ai.enabled` (`false`), `ai.provider` (`inherit` · `none` · `openai-compatible` · `anthropic`, default `inherit`), `ai.provider_base_url`, `ai.provider_credentials` (secret, step-up), `ai.speech_base_url`, `ai.speech_credentials` (secret, step-up), `ai.models` (json `{ chat, vision, stt, tts }`), `ai.features` (multi-select `vision` · `stt` · `tts` · `agent`, default empty), `ai.agent.allowed_task_types` (default empty), `ai.agent.require_confirmation` (`true`), `ai.sync_timeout_ms` (`30000`), `ai.monthly_token_budget` (`0` = unlimited), `ai.store_payloads` (`full` · `redacted` · `none`, default `redacted`), `ai.retention_days` (`90`), `ai.learning.auto_lessons` (`false`), `ai.learning.few_shot_examples` (`0`).

**Task types and runner.** AI operations are task types declared with `defineTask` in `apps/api/src/modules/ai/jobs.ts` (§12.6), queue `ai` (§12.5), permission `ai.use`, `sideEffects: true` (calls an external provider): `ai.analyze_image { fileId, prompt?, outputSchema? }`, `ai.transcribe { fileId, language? }`, `ai.synthesize { text, voice?, locale? }` (result stored as an audio file through `storeResult`), `ai.agent_chat { conversationId, messages, confirmedToolCallIds? }` and `ai.learning.export { from, to }` (`ai.manage`). Being task types, they appear in `GET /v1/task-types` and can be scheduled as tenant routines. The runner `ctx.ai.run(taskKey, params, { mode: 'sync' | 'async' })`:

- `sync`: runs inline under `ai.sync_timeout_ms` (`504 ai_timeout` on expiry), returns the result and writes only `ai_interactions`.
- `async`: creates a `tasks` row (`origin` `api`, `manual` or `agent`) and enqueues `tasks.run`; the handler calls the same runner and stores `result`/`result_file_id`. The task is visible in *Jobs › Tasks* like any other task.
- Gating before any provider call, in order: `platform.ai.enabled` (while off, every `/v1/ai/*` route answers 404; the module is always mounted because the switch is live) → `ai.enabled` → the capability is in `ai.features` → the effective driver supports it → the monthly budget (`ai.monthly_token_budget`, counted from `ai_interactions`) is not exhausted. Errors: `403 ai_disabled`, `403 ai_feature_disabled`, `422 ai_provider_not_configured`, `422 ai_capability_unsupported`, `429 ai_budget_exceeded`, `504 ai_timeout`.
- Every call, sync or async, succeeded or failed, writes one `ai_interactions` row (§7.5) and one `info` line in the service log without content (`taskKey`, `provider`, `model`, `inputTokens`, `outputTokens`, `durationMs`, `interactionId`), and emits `ai.slow` / `ai.high_tokens` to the performance log when the thresholds `perf.ai_slow_ms` / `perf.ai_max_tokens` are exceeded (§17.5).

**Agent.** `ai.agent_chat` exposes system task types as tools: the tool set is the task registry ∩ `ai.agent.allowed_task_types` ∩ the caller's permissions, each tool's schema being the task's `paramsSchema`. Task types with `sideEffects: true` always require confirmation; with `ai.agent.require_confirmation = true` every tool call does. A call needing confirmation returns `status = needs_confirmation` with the proposed tool calls; the panel shows a dialog and the next request carries `confirmedToolCallIds`. Each executed tool call becomes a `tasks` row with `origin = agent` and an audit entry `ai.agent.tool_call` with `taskId`. A parameter validation failure is returned to the model exactly once (self-correction); a second failure is recorded as a failed interaction and becomes a lesson candidate. The agent is stateless on the server: the panel keeps the transcript and resends it; `conversation_id` correlates the `ai_interactions` rows. The system prompt is fixed text in code plus `general.name` and the locale, the enabled lessons (bounded to a fixed number of characters) and `ai.learning.few_shot_examples` interactions rated `up`. It never contains secrets, sensitive settings or data of another tenant: everything comes from the caller's `ctx`. In `multi` mode the system tenant's agent has no platform task types in its allow-list by default.

**Learning.** Two tenant tables (§7.5): `ai_interactions` (every call with tokens, latency, status, error, optional payloads per `ai.store_payloads`, rating and correction) and `ai_lessons` (short instructions injected into the system prompt, each with a `trigger` of `failure`, `feedback` or `manual` and a `source_interaction_id`). Users rate an interaction with `POST /v1/ai/interactions/:id/feedback { rating, correction?, comment? }`. With `ai.learning.auto_lessons = true`, a `down` rating with a correction and every failure (timeout, invalid response, rejected tool call) create a lesson with `enabled = false` for review; lessons can always be created and edited by hand. `ai.learning.export` produces a JSONL dataset `{ input, output, rating, correction, lesson }` in `files` for external fine-tuning (roadmap). Retention: the tenant cron `ai.history_cleanup` (daily, `tenantAdjustable: false`) deletes interactions older than `ai.retention_days`; lessons never expire.

**Routes** (all under `/v1/*`, registered in the isolation manifest, §18.3):

| Route | Permission | Notes |
|---|---|---|
| `POST /v1/ai/run { taskKey, params, mode }` | `ai.use` (+ the task type's permission) | sync → `200 { result, interactionId, usage }`; async → `202 { taskId }` |
| `GET /v1/ai/status` | `ai.use` | effective configuration per capability (provider, model, enabled, supported), budget used; credentials masked |
| `POST /v1/ai/test { capability }` | `ai.manage` | minimal call per capability (chat "ping", embedded test image, embedded test audio, one-sentence TTS); recorded with `kind = test` |
| `GET /v1/ai/interactions`, `GET /v1/ai/interactions/:id` | `ai.use` (own) · `ai.manage` (all) | filters `kind`, `status`, `rating`, date range; cursor pagination |
| `POST /v1/ai/interactions/:id/feedback` | `ai.use` (own) · `ai.manage` (all) | `{ rating, correction?, comment? }` |
| `GET`/`POST /v1/ai/lessons`, `PUT`/`DELETE /v1/ai/lessons/:id` | `ai.manage` | |

**Permissions, audit, security.** Tenant permissions `ai.use` and `ai.manage` (§9.7). Step-up for `ai.provider_credentials` and `ai.speech_credentials` (§9.5). Audit actions: `ai.run_requested` (`taskKey`, `mode`, `interactionId`/`taskId`, never content), `ai.feedback_given`, `ai.lesson.created|updated|deleted`, `ai.agent.tool_call`, `ai.test_run`. Threat model row "Prompt injection via agent tools" in §14.8. Privacy follows §15.4: sensitive data goes to a self-hosted provider or one with a DPA; `ai.store_payloads = none` keeps prompts and outputs out of the database. Isolation: interactions and lessons live in the tenant database, the agent only executes task types under the caller's tenant `ctx`, and provider credentials are encrypted with `packages/crypto` (§14.4).

**Panel** (§16.2). Section **AI**, visible only when `GET /public/config` reports `ai.enabled`: *Settings* (generated from the registry, "Test connection" button per capability), *Playground* (tabs *Image analysis* — upload or pick a file —, *Speech to text* — upload or record from the microphone —, *Text to speech* with playback, *Agent chat* with the confirmation dialog and links to the created tasks; every result shows tokens, latency and the rating control; a "run in background" toggle sends the request as `async` and links to *Jobs › Tasks*), *Interactions* (list, filters, detail, feedback) and *Lessons* (list, enable/disable, create). `GET /auth/me` adds the tenant's effective AI capabilities to the feature flags.

---

## 12. Fast-path stores & background jobs

### 12.1 Selection at boot

`apps/api/src/stores/index.ts` (`createStores`, attached to the server and the worker as `app.stores`) builds every store once:

| Interface | `REDIS_URL` set | `REDIS_URL` empty (Postgres) | `REDIS_URL` empty (MariaDB) |
|---|---|---|---|
| `SessionStore` | Redis hashes with TTL | `sessions` table | `sessions` table |
| `CacheStore` | Redis strings with TTL | `cache_entries` + cleanup cron | same |
| `RateLimitStore` | Redis `INCR`/`PEXPIRE` | `rate_limits` upsert | same |
| `LockProvider` | Redis `SET NX PX` | `locks` table with expiry | same |
| `EventBus` | Redis pub/sub | `LISTEN/NOTIFY` (dialect adapter) | `events` table polled every 1 s (`created_at` watermark with a 5 s overlap and seen-id dedupe; starts at the current time, never replays; rows pruned after 24 h) |
| `JobQueue` | BullMQ | pg-boss | `jobs` table; a worker claims a row with a conditional `UPDATE` on the lease, so one row runs once across workers; dead letters keep `run_at = 9999-01-01` |

If `REDIS_URL` is set but Redis is unreachable at boot: `REDIS_REQUIRED=true` aborts startup; `false` logs a warning and starts with the `sql` implementations. The choice is fixed for the process lifetime (no hot failover, which would split sessions and queues across two systems). Mixed fleets (some processes on Redis, some on SQL) are forbidden; `/health/ready` exposes `stores.backend` (`redis`, `sql` or `memory`) so operators can verify. A process started without a system DB (the DB-less development server) falls back to in-memory stores and reports `memory`; that backend is never valid for more than one process.

### 12.2 Interfaces

```ts
interface SessionStore { get(id): Promise<Session|null>; create(s): Promise<void>; touch(id, at): Promise<void>;
  update(id, patch): Promise<void>; delete(id): Promise<void>; deleteByUser(tenantId, userId, exceptId?): Promise<number>;
  deleteByTenant(tenantId): Promise<number>; }
interface CacheStore { get<T>(key): Promise<T|null>; set<T>(key, value, ttlSeconds): Promise<void>; delete(key): Promise<void>;
  deletePrefix(prefix): Promise<void>; getOrSet<T>(key, ttl, fn): Promise<T>; }
interface RateLimitStore { hit(key, windowMs, max): Promise<{ allowed: boolean; remaining: number; resetAt: Date }>; }
interface LockProvider { withLock<T>(name, ttlMs, fn: () => Promise<T>): Promise<T|undefined>; } // undefined = not acquired
interface EventBus { publish(topic, payload): Promise<void>; subscribe(topic, handler): () => void; }
interface JobQueue { enqueue(name, payload: { tenantId: string } & object, opts?: JobOptions & { runAt?: Date }): Promise<string>;
  work(name, handler, opts?): void; cancel(id): Promise<boolean>; stats(): Promise<QueueStats>;
  deadLetters(filter): Promise<DeadLetter[]>; retry(id): Promise<boolean>; discard(id): Promise<boolean>; }
```

Keys passed to `CacheStore`, `RateLimitStore` and `LockProvider` are automatically prefixed by the `ctx` wrappers (`mj:<tenantId>:` or `mj:platform:`, `prefixedCacheStore`/`tenantCachePrefix` in `stores/cache-store.ts`); the raw stores are reachable only from the platform layer (`app.stores`). The per-user permission grants of §9.7 are cached through the tenant-prefixed `ctx.cache` (30 s); resolved settings under `mj:<tenantId>:setting:<key>` (§11.4).

### 12.3 Cache

Used for: tenant registry, permission sets, settings, Meta token metadata, idempotency keys, translation results (§15.4), the per-tenant scheduler summary `mj:<tenantId>:scheduler` (§12.6) and the performance threshold snapshot (§17.5). TTLs are short (≤ 5 min) except where invalidation is explicit. Cached values never contain decrypted secrets.

### 12.4 Rate limiting

`@fastify/rate-limit` with a custom store over `RateLimitStore`, registered globally with one `keyGenerator` that classifies every request into `default` (1200 / minute, keyed by principal when authenticated else IP), `auth` (480 / minute, all of `/auth/*`, keyed by session once signed in and by IP otherwise — a screening venue puts a dozen or more devices behind one public IP, and an IP-keyed budget for signed-in calls such as `GET /auth/me` let them starve each other; `/auth/login` shares the same 480 / minute per IP, and the brute-force-sensitive routes keep the tight overrides below) or `mfa_verify` (10 / minute by IP, `/auth/mfa/verify`). Individual routes may declare `config: { rateLimit: { max, timeWindow } }` to tighten or loosen the numeric budget on top of the same class and key — it is not a separate check. Routes with an explicit override: `/auth/reauth`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/invitations/accept` and `/auth/mfa/challenge` are tightened to 10 / minute, and `/auth/invitations/inspect` (the accept page's read-only validity check) to 30 / minute; `POST /webhooks/meta` is raised to 10000 / minute to accommodate provider traffic volume (the other `/webhooks/meta/*` routes are public and low-volume, so they keep the `default` class's IP-keyed 600 / minute). Every other route relies on its class default. Per-tenant outbound quotas for messaging and publishing are separate (§13). Limits are tenant settings where documented.

### 12.5 Jobs

- Queues: `default`, `email`, `webhooks`, `messaging`, `translation`, `maintenance`, `tenant` (provisioning/migrations), `tasks` (one-off and routine tasks, §12.6) and `ai` (AI task types, §11.7). Each has its own concurrency and retry policy (exponential backoff with jitter, max attempts 5 by default; `webhooks` 10; `tasks` and `ai` use the task type's `maxAttempts`).
- Delayed jobs: `enqueue(name, payload, { runAt })` maps to pg-boss `startAfter`, BullMQ `delay` and the `run_at` column of the SQL queue. There is no cron API in the queue: recurring work is driven by the worker scheduler (§12.6). `singletonKey` means "at most one queued job per key"; the pg-boss backend keeps its queues on the `standard` policy (the `short`/`stately` policies would also collapse keyless jobs) and applies the rule itself with a `findJobs` check before `send`, which the scheduler lock makes race-free for the crons that rely on it. pg-boss creates the dead-letter queue before the others and refreshes its queue counts from a monitor cache (about every minute), so `stats()` and the panel *Queues* tab are coarse. Job ids are `<queue>:<backend id>`; a malformed id is a normal `false` from `cancel`/`retry`/`discard`, never a database error.
- Job contract: `{ name, tenantId, payload, requestId?, actor? }`. Handlers receive `(ctx, payload, job)`; `ctx` is built by the worker (§6.4) and includes `ctx.db` for the tenant.
- Fairness: the worker limits concurrent jobs per tenant (`maintenance`, `messaging`, `translation`, `tasks` and `ai` queues) so one tenant cannot starve others.
- Tasks: the job `tasks.run { tenantId, taskId }` loads the `tasks` row, skips it when already `cancelled`, marks it `running` and executes the task type's handler with a `TaskContext` — `progress(pct, message)`, `log` (child logger with `taskId`), `signal` (cooperative cancellation, checked by `progress()`), `storeResult(stream | buffer, { filename, mimeType })` (writes a `files` row and sets `result_file_id`). The handler ends with `succeeded` (`result` json and/or `result_file_id`) or, after `maxAttempts`, `failed` (§12.6).
- Idempotency: handlers must tolerate duplicates (at-least-once delivery). Side effects outside the DB (sending a message) check a durable marker first (`messages.external_id`).
- Dead letters: after max attempts the job is kept with `failed` status; the platform panel lists them with retry/discard (`platform.jobs.manage`); tenant users see their own failed jobs read-only (`jobs.read`, *Queues* tab of the *Jobs* page).
- Worker runtime (`apps/api/src/jobs/runtime.ts`): registers the handlers, crons and task types of every module's `jobs.ts`, builds `ctx` per job from `TenantDbManager`, applies the per-tenant limiter and the run wrapper of §12.6, and is shared by the tests through a `MemoryJobQueue`.

### 12.6 Crons and scheduled tasks

Recurring work (crons) and one-off heavy work (tasks) share the worker and the `JobQueue`, but are configured and recorded in their own tables: the queue holds transient execution (a job lives as long as its attempt), while crons and tasks are durable configuration and history with different lifecycles, retention and permissions. Crons never use queue-native scheduling (`pg-boss` singleton keys, BullMQ repeatable jobs); the worker scheduler below behaves identically on every backend.

**Registries.** Each module declares its crons and task types in `jobs.ts`; the registries live in `apps/api/src/lib/jobs-registry.ts`.

```ts
defineCron({ key: 'files.purge', scope: 'tenant', queue: 'maintenance', schedule: '30 3 * * *',
  timezone: 'UTC', configurable: true, tenantAdjustable: true, minIntervalMinutes: 60,
  description: 'Removes files deleted more than thirty days ago and their stored objects.' });
defineTask({ key: 'audit.export', queue: 'tasks', paramsSchema: Type.Object({ from: Type.String(), to: Type.String(), format: Type.Union([Type.Literal('csv'), Type.Literal('json')]) }),
  permission: 'audit.read', schedulable: true, sideEffects: false, description: 'Exports the audit entries of a date range as a CSV or JSON file.' });
```

- `scope: 'platform'` runs once per installation with the system tenant's `ctx`; `scope: 'tenant'` runs once per `active` tenant (in `single` mode the only tenant is the system tenant). `configurable: false` freezes the cron for everyone (its schedule is a code constant); `tenantAdjustable: false` lets only the platform layer change it. Descriptions are i18n keys.
- `defineTask` declares a **task type**: something that can run once on demand and, when `schedulable`, be put on a tenant routine. `paramsSchema` (TypeBox) validates `params` and generates the panel form with the settings registry generator; `permission` is required in addition to `jobs.manage`; `sideEffects: boolean` (`false` by default) marks a task as having effects outside the database (an external API call, a message send) that make blind retries unsafe (`apps/api/src/jobs/runtime.ts` only retries when `sideEffects` is false) and, once §11.7 lands, will drive the agent confirmation rule.

**Configuration layers.**

| Layer | Who | Lives in | Effect |
|---|---|---|---|
| a. Platform | `platform.jobs.manage` | `cron_schedules` (system DB), one row per key | enable/disable, expression, timezone, `tenant_adjustable`; the only layer for `scope: platform` |
| b. Tenant defaults | code + layer a | `defineCron` + `cron_schedules` | every active tenant receives the cron unless excluded |
| c. Tenant | `jobs.manage` (tenant) | `cron_overrides`, `scheduled_tasks` (tenant DB) | exclude (`enabled = false`), own schedule/timezone (only when `tenant_adjustable`), routines over `schedulable` task types |
| One-off tasks | `jobs.manage` + the type's `permission` | `tasks` (tenant DB) | single execution with status, progress, result, cancellation, expiry |

Effective values of a tenant cron: code → platform row → tenant override (only when `tenant_adjustable`). Default timezone is `UTC` for the platform layer and the tenant setting `general.timezone` for overrides and routines. In the system tenant, `GET /v1/crons` also lists the `platform` crons, editable there with `platform.jobs.manage` (same convention as `platform`-scoped settings, §11.4), so `single` mode has a full UI without mounting `/platform/*`.

`description` is English documentation for operators and the OpenAPI document; the panel shows `jobs:crons.<key>.description` and `jobs:tasks.<key>.description` from the catalogs (`en` and `es`), so every user-facing text still comes from i18n (§15.2). Task types declare `sideEffects: boolean`; `paramsSchema` defaults are applied (`Value.Default`) before validation so routines and forms may omit optional params.

**Scheduler** (`apps/api/src/jobs/scheduler.ts`).

- Every worker ticks every 60 s under `LockProvider.withLock('scheduler', 55_000)`; only the lock holder runs the tick. At boot `reconcile` aligns `cron_schedules` with the code: missing keys are inserted with code defaults, `configurable: false` keys get their code values forced, keys that no longer exist are marked `orphaned` (listed, never run).
- A tick reads **only the system DB and the cache**: (1) due `platform` crons (`enabled`, `next_run_at <= now`) → insert a `cron_runs` row in the system DB, enqueue `<key>` with `tenantId = system`, advance `next_run_at` with `cron-parser`; (2) due `tenant` crons per layer a → for every `active` tenant of the cached registry (§6.5) enqueue `<key>` with that `tenantId`, unless the tenant's cached summary excludes it or gives it an own schedule; (3) tenant-owned entries (overrides with a schedule, `scheduled_tasks`) come from the cache entry `mj:<tenantId>:scheduler` = `{ excluded[], custom[], nextDue }`; the scheduler opens a tenant DB only when `nextDue <= now` or the entry is missing. Every write through the API and every enqueue invalidates the entry, so hundreds of tenants do not mean hundreds of connections per minute under `TENANCY_MAX_TENANT_POOLS`; (4) a due routine creates a `tasks` row (`origin = schedule`) and enqueues `tasks.run { tenantId, taskId }`.
- **Catch-up:** after missed ticks (worker down) each overdue cron runs **once** and `next_run_at` jumps to the next future occurrence; missed slots are never replayed.
- **Suspension:** tenants that are not `active` get no fan-out and their entries are ignored; on restore `next_run_at` is recomputed forward with `recomputeForward(db.write, now)` (no burst). Deprovisioning deletes the tenant's `tenant_cron_state` rows.
- **Run wrapper:** the worker wraps every cron handler: it inserts/updates `cron_runs` in the tenant DB (`started_at`, `finished_at`, `status`, `error`, `attempt`, `origin: schedule | manual`), upserts `tenant_cron_state` in the system DB for tenant crons (`tenant_id`, `key`, `last_run_at`, `last_status`; derived state only, never tenant data), emits `job.slow` / `task.slow` to the performance log when the run exceeds `perf.slow_job_ms` (§17.5), and publishes `tenant:<id>:crons`, `tenant:<id>:tasks` or `platform:crons` on the `EventBus`.

**Tasks.** A task is one execution of a task type: `tasks` row (`origin` `manual | schedule | api | agent`, status `queued → running → succeeded | failed | cancelled`, `progress`, `progress_message`, `result` json, `result_file_id`, `error`, `attempts`, timestamps) plus the job `tasks.run` in the `tasks` queue (low concurrency, per-tenant limit, retries per `maxAttempts`). The handler receives the `TaskContext` of §12.5. Cancelling sets `status = cancelled`, calls `JobQueue.cancel` when still queued, and raises the cooperative flag that `progress()` checks when already running. `GET /v1/tasks/:id/result` returns a signed URL of the result file (§11.5).

**Retention.** The tenant cron `jobs.history_cleanup` (daily, `tenantAdjustable: false`) deletes `cron_runs` and finished `tasks` older than `jobs.history_retention_days` together with their result files.

**Guardrails and errors.** Five-field expressions validated with `cron-parser`; `jobs.tenant_min_interval_minutes` and the cron's `minIntervalMinutes` bound overrides and routines; `jobs.tenant_max_scheduled_tasks` caps routines per tenant; `params` are validated against `paramsSchema`; "run now" and `runAt` respect the per-tenant queue limit. Errors: `403 cron_not_adjustable` (`configurable: false` or `tenant_adjustable: false`), `422 invalid_cron_expression`, `422 cron_interval_too_short`, `422 scheduled_tasks_limit_reached`.

**Routes.** Tenant scope (`/v1/*`, all in the isolation manifest, §18.3):

| Route | Permission | Notes |
|---|---|---|
| `GET /v1/crons` | `jobs.read` | effective list: key, scope, description, effective schedule and timezone, `source` (`default`, `platform`, `tenant`), enabled, adjustable, last and next run |
| `PUT /v1/crons/:key` `{ enabled, schedule?, timezone? }`, `DELETE /v1/crons/:key` (back to default) | `jobs.manage` | platform crons in the system tenant need `platform.jobs.manage` |
| `POST /v1/crons/:key/run` | `jobs.manage` | enqueues one run with `origin = manual` (`cron_runs` row created up front with `status = queued`) |
| `GET /v1/crons/:key/runs` | `jobs.read` | cursor over `cron_runs` |
| `GET /v1/crons/preview?schedule=&timezone=` | `jobs.read` | next five occurrences; keeps `cron-parser` out of the panel |
| `GET`, `POST /v1/scheduled-tasks`; `GET`, `PUT`, `DELETE /v1/scheduled-tasks/:id`; `POST /v1/scheduled-tasks/:id/run` | `jobs.read` for `GET`, `jobs.manage` otherwise, plus the task type's `permission` | routines; `run` creates a `tasks` row with `origin = manual` and `scheduled_task_id` set |
| `GET /v1/task-types` | `jobs.read` | registry with `paramsSchema`, `schedulable`, `permission` |
| `GET`, `POST /v1/tasks`; `GET /v1/tasks/:id`; `POST /v1/tasks/:id/cancel`; `GET /v1/tasks/:id/result` | `jobs.read` for `GET`, `jobs.manage` + the type's `permission` for `POST` | one-off tasks; `result` answers with a signed URL |
| `GET /v1/jobs` | `jobs.read` | queue overview (`backend`, per-queue counts) and the tenant's dead letters, read-only |

Platform scope (`/platform/*`, `multi` only, `platform.jobs.manage`): `GET /platform/crons` (every key with scope, state, `tenant_adjustable`, `orphaned`, count of exclusions and overrides), `PUT /platform/crons/:key { enabled, schedule, timezone, tenantAdjustable }`, `POST /platform/crons/:key/run { tenantId? }` (one tenant or fan-out), `GET /platform/crons/:key/runs` (system DB), `GET /platform/crons/:key/tenants` (from `tenant_cron_state`).

**Panel.** Tenant page *Jobs* with the tabs *System crons* (toggle, presets hourly/daily/weekly/custom plus expression, preview of next runs, run now, history), *Routine tasks* (CRUD with a type picker and the form generated from `paramsSchema`), *Tasks* (live progress over SSE, cancel, download result) and *Dead letters* (read-only queue failures). Platform page *Crons* (Stage 6): every key, edit, `tenant_adjustable` lock, run now for one or all tenants, `orphaned` markers, last state per tenant.

**Audit.** `cron.override_set`, `cron.override_cleared`, `cron.run_requested`, `scheduled_task.created | updated | deleted | run_requested`, `task.requested`, `task.cancelled`; platform: `platform.cron.updated`, `platform.cron.run_requested`. Task `params` are omitted from the audit entry when the type marks them sensitive.

**Day-one crons.** Platform scope: `sessions.cleanup` (hourly), `cache.cleanup` (hourly, `sql` backend only), `tenant.schema_check` (daily, schema drift; in `single` mode it checks the system DB only). Tenant scope: `audit.retention` (daily, §11.3), `files.purge` (daily, soft-deleted files), `email_log.cleanup` (weekly), `jobs.history_cleanup` (daily, `tenantAdjustable: false`), `channels.token_check` (daily, `tenantAdjustable: false`, §13.9), `ai.history_cleanup` (daily, `tenantAdjustable: false`, §11.7).

**Day-one task types by stage.** Stage 5: `audit.export` (date range → CSV/JSON in `files`, `audit.read`), `users.export` (CSV, `users.read`). Stage 7: `inbox.export` (conversations CSV, `inbox.read`). Stage 9: `crypto.rotate` (platform, step-up, §14.4). Stage 11: `translation.backfill` (translates existing content through the provider, `translations.review`; the canonical "heavy task against another API"). Stage 12: `ai.analyze_image`, `ai.transcribe`, `ai.synthesize`, `ai.agent_chat`, `ai.learning.export` (§11.7).

### 12.7 Real-time

The API exposes `GET /v1/events` (SSE, `session: true`) per tenant; the worker publishes to `EventBus` topics `tenant:<id>:<topic>` (`crons`, `tasks`, `jobs`, `inbox`, …) and `platform:<topic>` (`crons`, `settings`); the API fans out to connected clients (`modules/jobs/sse.ts`). Heartbeat every 25 s; each process keeps a ring buffer of the last 100 events per tenant so a client reconnecting with `Last-Event-ID` receives what it missed (best effort, per process); a session may hold at most three open streams. The panel reads the stream with `fetch` (`useTenantEvents`) rather than `EventSource`, because the session cookie and the `X-Requested-With` header travel like any other API call; on error it reconnects with backoff and, while disconnected, the *Jobs* page polls. Used by the inbox, the jobs page (live cron runs and task progress) and the AI playground.

---

## 13. Integrations (Meta)

### 13.1 Scope

Messaging: WhatsApp Cloud API, Messenger (Facebook Pages), Instagram Direct. Publishing of posts (Facebook Page feed, Instagram) was part of the starter (Stage 8) and has been removed; it is not part of this product. One platform-level Meta App (`META_*`); each tenant connects its own assets (phone numbers, Pages, IG accounts) through OAuth.

### 13.2 Package structure

```
packages/integrations/src/
├── core/            # interfaces, connectorRegistry, errors
├── meta/
│   ├── graph.ts     # MetaGraphClient (fetch wrapper: version, appsecret_proof, retries, rate-limit headers)
│   ├── oauth.ts     # OAuthConnector: Facebook Login for Business + WhatsApp Embedded Signup
│   ├── webhooks.ts  # WebhookVerifier + payload normalizers
│   ├── whatsapp.ts  # MessagingConnector for WhatsApp
│   ├── messenger.ts # MessagingConnector for Pages
│   ├── instagram.ts # MessagingConnector (DM)
└── index.ts
```

```ts
interface OAuthConnector { authorizeUrl(state, opts): string; exchangeCode(code): Promise<TokenSet>;
  listAssets(token): Promise<Asset[]>; subscribeWebhooks(asset, token): Promise<void>; revoke(asset): Promise<void>; }
interface MessagingConnector { sendText(channel, to, text, opts?): Promise<SendResult>;
  sendMedia(channel, to, media, opts?): Promise<SendResult>; sendTemplate(channel, to, template, params): Promise<SendResult>;
  markRead(channel, messageId): Promise<void>; parseInbound(event): NormalizedInbound[]; }
interface WebhookVerifier { verifyChallenge(query): string | null; verifySignature(rawBody, header): boolean; }
connectorRegistry.get(provider: 'meta', capability: 'oauth' | 'messaging', type: ChannelType)
```

`MetaGraphClient` uses `undici`, pins `platform.meta.graph_version`, adds `appsecret_proof`, honours `X-Business-Use-Case-Usage`/`X-App-Usage` headers (backs off when usage > 90 %), retries only on 429 and 5xx with jitter, and never logs tokens.

### 13.3 OAuth and Embedded Signup

- Pages/Instagram: Facebook Login for Business with `platform.meta.login_config_id`. WhatsApp: Embedded Signup with `platform.meta.wa_embedded_signup_config_id`. The Meta routes are always mounted and answer 404 until `platform.meta.enabled` is on and the app id and secret are set; the connectors read the app credentials per call, so enabling Meta needs no restart.
- `state` = base64url of `{ tenantId, userId, nonce, exp }` signed with HMAC-SHA256 (`SECURITY_STATE_SECRET`), single use (nonce stored in `CacheStore` for 10 min).
- Redirect URI: `APP_API_URL/v1/integrations/meta/callback` (must be registered in the Meta app).
- After the exchange: long-lived user token → Page tokens / WABA system user token; the user picks assets; each becomes a `channels` row (token encrypted, AAD `channels|access_token_enc|<channelId>`); `channel_routes` in the system DB maps the asset's external id to the tenant; webhooks are subscribed per asset.
- Deauthorize and data-deletion callbacks (`/webhooks/meta/deauthorize`, `/webhooks/meta/data-deletion`) mark channels `disabled`, schedule deletion of stored conversation data for the affected identities and return the confirmation code Meta expects.

### 13.4 Webhooks

- `GET /webhooks/meta` verifies `hub.verify_token` with `timingSafeEqual` against `platform.meta.webhook_verify_token` (chosen by the operator and entered in the Meta dashboard; an empty token refuses verification) and echoes `hub.challenge`.
- `POST /webhooks/meta`: raw body captured; `X-Hub-Signature-256` verified with `platform.meta.app_secret`; each `entry` is looked up in `channel_routes` by its external id; unknown → acknowledged and counted; known → `webhook_events` dedupe insert (provider + event id, or a hash of entry + timestamp when Meta gives no id) then `enqueue('webhooks.meta', { tenantId, channelId, entry })`. The handler responds `200` within 2 s regardless of processing.
- The `webhooks` job normalizes the entry (`parseInbound`) into contacts, conversations and messages, updates delivery statuses, downloads media through the Graph API into storage, and publishes `inbox.message` events.

### 13.5 Inbox model

- A `contact` groups identities across channels (WhatsApp id, PSID, IGSID); merges are manual (`inbox.write`) and audited.
- A `conversation` is one contact on one channel; `window_expires_at` = last inbound + 24 h (WhatsApp/Messenger/Instagram customer-service window). Outside the window, WhatsApp requires an approved template; Messenger/Instagram require a message tag or fail. The API enforces this and the panel shows the state.
- Messages: `direction`, `type` (`text`, `image`, `video`, `audio`, `document`, `sticker`, `location`, `template`, `interactive`, `reaction`, `unsupported`), `payload` keeps the normalized provider payload; attachments are `files`.
- Assignment, open/close, unread counts, search over body (and translations, §15.4). SSE keeps the panel live.

### 13.6 Outbound messaging

- `POST /v1/inbox/conversations/:id/messages` creates a `queued` message and enqueues `messaging.send`. The job calls the connector, stores `external_id`, and updates status from webhook status events. Retries only on 429/5xx; 4xx are final (`failed` with the provider error code and a localized explanation).
- Per-tenant outbound limits (tenant settings, defaults 80 msg/s WhatsApp aggregate, lower for Messenger) enforced with `RateLimitStore`.
- WhatsApp templates: `wa_templates` synced from the WABA (`GET /v1/channels/:id/templates/sync`), status tracked from webhooks; sending a template validates parameter counts.
- **MFA sender**: a WhatsApp channel with `mfa_sender = true` sends OTP messages with an *authentication* category template (`otp_code` with copy-code button). The channel-backed `MfaSender` (§9.4) calls `MessagingConnector.sendTemplate` directly (bypassing the inbox tables) with a dedicated rate limit.

### 13.7 Publishing (removed)

The Facebook/Instagram publishing pipeline and insights (former §13.7 and §13.8: `social_posts`, `social_post_targets`, `/v1/posts`, `posts.*` permissions, `publishing` queue and crons, `PublishingConnector`, `MediaPolicy`, calendar UI) were removed on 2026-11-30 because the product built on this starter does not use them. Tenant tables are dropped by migration `0009_drop_publishing` (postgres) / `0006_drop_publishing` (mariadb). History is kept in `plan/08-integrations-publishing.md`.

### 13.9 Token lifecycle

The tenant cron `channels.token_check` (daily, `tenantAdjustable: false`, §12.6) calls `debug_token` for every active channel; tokens expiring within 7 days or invalid mark the channel `needs_reauth`, emit an event, notify tenant admins by email once, and pause sending on that channel. Reconnecting through OAuth restores it.

### 13.10 Meta permissions and App Review

Documented in `docs/runbooks/meta-app.md`: required permissions (`pages_show_list`, `pages_messaging`, `pages_read_engagement`, `instagram_basic`, `instagram_manage_messages`, `whatsapp_business_management`, `whatsapp_business_messaging`, `business_management`), the App Review submission checklist, test users and the privacy/data-deletion URLs the app must expose.

---

## 14. Security

### 14.1 Headers and transport

`@fastify/helmet` with a strict CSP for the API responses; the panel's CSP is set by the reverse proxy (`default-src 'self'`, `connect-src` to `APP_API_URL`, `img-src` to storage origins, no inline scripts). HSTS in production. `SECURITY_TRUST_PROXY` controls `X-Forwarded-*` handling; client IPs are taken only from trusted proxies.

### 14.2 CORS and CSRF

- Path topology: same origin, CORS disabled.
- Subdomain topology: `@fastify/cors` allows `https://<label>.APP_BASE_DOMAIN` for known tenant slugs and the admin subdomain, plus `SECURITY_CORS_EXTRA_ORIGINS`; `credentials: true`.
- CSRF: cookies are `SameSite=Lax`; every state-changing request must carry `X-Requested-With: mjolnir` (a custom header forces a CORS preflight for cross-origin callers) and an `Origin`/`Sec-Fetch-Site` that matches the allowed origins. Requests failing this are rejected with `403 csrf_rejected` before body parsing.

### 14.3 Passwords

Argon2id, memory 64 MiB, iterations 3, parallelism 1 (tunable by constants in `packages/crypto`); minimum length 12, checked against a breached-password bloom filter shipped in `packages/crypto` (offline) and against the user's email; no composition rules.

### 14.4 Encryption at rest (`packages/crypto`)

- AES-256-GCM envelope: ciphertext format `v1.<kid>.<iv>.<tag>.<data>` (base64url). AAD is `"<table>|<column>|<rowId>"` so a ciphertext cannot be moved between rows.
- Keys come from `SECURITY_ENCRYPTION_KEYS` (`kid:base64`) through a `KeyProvider` (`env` today, `kms` roadmap). `SECURITY_ENCRYPTION_ACTIVE_KID` encrypts; any listed key decrypts.
- Rotation: add a new key, set it active, run the platform task type `crypto.rotate` (platform panel, step-up, §12.6) which re-encrypts every registered encrypted column (`tenants.db_url_enc`, `tenants.db_readonly_url_enc`, `channels.access_token_enc`, `mfa_methods.secret_enc`, secret settings) in batches; retire the old kid afterwards (`encryption_keys.retired_at`).
- Hashing helpers: `sha256`, `hmac`, `timingSafeEqual`, `randomToken(bytes)`.

### 14.5 Uploads and outbound requests

Uploads follow §11.5. All outbound HTTP from the API goes through `safeFetch` (`apps/api/src/lib/safe-fetch.ts`): resolves DNS first, rejects private/loopback/link-local ranges unless allow-listed, caps redirects and body size, and enforces timeouts. User-supplied URLs (link posts, media URLs), translation providers (§15.4) and AI providers (§11.7) always pass through it. Calls slower than `perf.slow_outbound_ms` emit `outbound.slow` to the performance log (§17.5).

The allow-list is per call site, never global: only the operator-configured `AI_ALLOW_HOSTS` (§5.3) reaches `safeFetch`, and only from the AI drivers (§11.7), so a self-hosted model on `localhost` or on an internal name works while webhooks, media URLs and every other outbound path keep the full restriction. A tenant may point `ai.provider_base_url` at one of those hosts but cannot add to the list, which stays a platform decision.

Platform-level `platform.smtp.host` and `platform.storage.s3_endpoint` (platform settings writable only by `platform.settings.write` with a step-up, §5.3) are operator-trusted, same as `DB_URL`/`REDIS_URL`, and are not restricted to public ranges (`platform.smtp.host` defaults to `127.0.0.1` for local dev). The tenant-writable `email.smtp.host` setting (§11.4) is a different trust tier — any tenant admin with `email.manage` can set it, and it drives a raw TCP connection (`nodemailer`) outside `safeFetch`'s HTTP-only reach — so writes to it are validated at settings-update time: a literal IP is checked with `isPublicAddress`, a hostname is resolved and every returned address checked the same way, and any private/loopback/link-local result is rejected with `validation_failed` / `blocked_host`. An unresolvable hostname is accepted; the test-email flow (§11.6) surfaces real connectivity failures.

### 14.6 Secrets handling

- Secrets never appear in logs (pino `redact` on known paths plus a serializer that masks values of keys matching `/(secret|password|token|key|dsn|url_enc)/i`; numeric token counts — `tokens`, `inputTokens`, `outputTokens`, `thresholdTokens` — are kept, and a string under those names is still masked), never in API responses (masked), never in the panel `.env`. The performance log never contains SQL parameters, request bodies or prompt contents (§17.5).
- Generated files containing secrets are created with mode `0600`.
- `mjolnir.config` is gitignored; CI verifies it is not committed.

### 14.7 Supply chain and runtime

- `pnpm` with a committed lockfile; `pnpm audit` and dependency review in CI; new dependencies require a justification in the PR description.
- Docker images run as non-root, read-only root filesystem, no shell in production images; Node started with `--disable-proto=delete --frozen-intrinsics` where compatible.
- Body size limits (1 MiB JSON, uploads per settings), JSON depth limits, `@fastify/under-pressure` sheds load at 503 when the event loop lags (`buildServer({ loadShedding: false })` keeps the plugin, so `/health/ready` still reports pressure, but disables the thresholds; only the test harnesses use it).

### 14.8 Threat model (summary)

| Threat | Control |
|---|---|
| Cross-tenant data access | §6.7 isolation, session authority, isolation suite |
| Credential stuffing | Argon2id, throttling, MFA policies, breached password filter |
| Session theft | HttpOnly/Secure cookies, hashed tokens, idle/absolute timeouts, regeneration, revoke-all |
| CSRF | SameSite + custom header + origin check |
| SSRF | `safeFetch` |
| Malicious uploads | magic-byte validation, re-encoding, attachment disposition, signed URLs |
| Webhook forgery / replay | HMAC signature, dedupe table, fast ack |
| Secret leakage | encryption at rest with AAD, redaction, masked responses |
| Privilege escalation via impersonation | tenant role, no platform permissions, audited both sides, tenant opt-out |
| Prompt injection via agent tools | allow-listed task types, caller permissions enforced server-side, confirmation for mutations, no secrets or cross-tenant data in prompts, tool outputs treated as data (§11.7) |
| Cross-tenant scheduling | cron and task configuration in the tenant database, fan-out from the tenant registry only, the scheduler never reuses a `ctx` across tenants, isolation suite cases (§18.3) |
| Supply chain | lockfile, audit, review |

---

## 15. i18n & user-generated content

### 15.1 Locale resolution

For each request: `user.locale` → `Accept-Language` (matched against `APP_SUPPORTED_LOCALES`, exact tag first, then language prefix) → tenant setting `general.default_locale` → `APP_DEFAULT_LOCALE`. The result is `ctx.locale`. The tenant default sits *below* the header because a client that states a preference is more specific than the tenant; it decides for API clients without one and for emails to people who have no profile yet (invitations), and it is seeded from the tenant's locale at provisioning (`tenants.default_locale` is only that seed). The panel sends its active locale as `Accept-Language`: before login that is the switcher choice saved in `localStorage` → the browser languages → `VITE_DEFAULT_LOCALE`; after login the profile locale is applied on session load and the switcher writes back to the profile (`PATCH /auth/me`).

### 15.2 Catalogs

`packages/i18n/messages/<locale>/<namespace>.json`, one file per entry of `NAMESPACES` in `packages/i18n/src/index.ts` (platform: `common`, `errors`, `auth`, `validation`, `enums`, `settings`, `emails`, `jobs`, `platform`, `inbox`, `channels`, `ai`, `translations`; Cleft Care EMR: `whatsapp` (also read by the API for the opt-out footer), `patients`, `chart`, `rounds`, `surgery`, `admin`, `reports`); a stage adds the namespace it needs there. `en` is the source of truth; `es` ships complete; missing keys fall back to `en` at runtime and fail `pnpm i18n:check` in CI. Keys are namespaced (`errors.tenant_mismatch`, `settings.security.mfa_policy.label`). The API localizes Problem Details (`title`, `detail`, per-field validation messages mapped from Ajv error keywords) and emails; the panel uses react-i18next with the same files (bundled per locale, lazy-loaded). Dates, numbers and relative times use `Intl` with `ctx.locale` and the user's timezone; the panel takes the timezone from the profile (`user.timezone`, the browser's when unset) and every formatter in `lib/format.ts` honours it. `pnpm i18n:check` fails on keys missing or extra in a locale, on empty values and on literal keys the code asks for (`t('ns:key')`, `useTranslation('ns')`, `t(locale, 'ns', 'key')`) that `en` lacks; unused keys are a warning (`--strict` makes them an error), except in the namespaces the code reads by runtime value (`emails` by template, `validation` by Ajv keyword).

### 15.3 Emails

Templates in `packages/email-templates` receive `locale`; subject and body come from the `emails` namespace; a plain-text version is always generated; the tenant name and branding come from settings.

### 15.4 User-generated content in several languages

**Problem.** The UI locale changes with the viewer; the content people write (notes, records, messages) is in whatever language they wrote it. Two bilingual users must be able to work on the same record in different languages, and readers must always be able to see the original.

**Principles.**

1. **Original is immutable.** The text the author typed is stored as written, together with `source_locale`.
2. **Translations are derived data.** They live in `content_translations` (§7.5), keyed by entity, field and target locale, cached by the hash of the source text, and can be regenerated at any time.
3. **Machine output is labeled.** The UI always shows which language is being displayed, whether it is machine-translated or reviewed, and offers *view original*.
4. **Prefer codified data.** Whenever a field can be an enum, a code (for example ICD/SNOMED in medical contexts), a structured form or a template with parameters, model it that way; those render natively in any locale without translation. Free text is the last resort.
5. **Provider is a tenant decision.** Sensitive content (medical, legal, financial) requires a self-hosted provider or one under a signed data-processing agreement; the platform never forces a provider on a tenant.

**Data model.** A table declares a translatable field with `translatable('notes', 'notes')` from `packages/db` (a DSL helper that adds `notes` and `notes_locale`), and the owning module registers the (`entity_type`, `field`) pair in its repository with `registerTranslatable({ entityType, field, table, id, text, locale, changedAt?, readPermission })`. The registry lets the translation routes, job and backfill read any registered field generically; `readPermission` is what a principal needs to read the entity, and every translation route checks it. The write hook needs `ctx` and the queue, so it lives in the API (`modules/translations/hooks.ts`): the module stores `detectSourceLocale()` in `<field>_locale` with the write, and calls `afterTranslatableWrite()` **after its transaction commits** (a job, or the inline test queue, must find the row). Day one: `message.body` and `contact.notes`. How a new module opts in: `docs/translation.md` §3.

**Detection.** `source_locale` defaults to the author's `ctx.locale`; when the text is long enough (≥ 20 characters) `tinyld` detection runs and, if it confidently disagrees, the detected locale wins. `tinyld`'s scores are not calibrated probabilities (plain Spanish sentences often score ~0.07 with every other language far below), so *confident* is: a score ≥ 0.7, or a lead of ≥ 2.5× over the runner-up with a score ≥ 0.05. The result is normalized onto `APP_SUPPORTED_LOCALES` plus the locales the tenant's provider reports (cached an hour per tenant). Detection also runs on inbound messages (§13.5) and sets the contact's `source_locale`. (The author-facing "detected, correct it" hint is not built yet.)

**Provider.**

```ts
interface TranslationProvider {
  readonly id: 'none' | 'libretranslate' | 'deepl' | 'llm';
  readonly supportsGlossary: boolean;
  translate(input: { text: string; sourceLocale: string; targetLocale: string; glossary?: Record<string,string>; format: 'text' | 'html'; signal?: AbortSignal }): Promise<{ text: string; detectedSourceLocale?: string }>;
  supportedLocales(): Promise<string[]>;
  healthcheck(): Promise<boolean>;
}
```

Drivers (`packages/translation`): `none` (translation features hidden), `libretranslate` (self-hosted, compose profile), `deepl` (`:fx` keys use the free host), `llm` (a fixed system prompt that treats the text as data, forbids additions or summaries and preserves tokens; implemented over the `ChatProvider` of `packages/ai` (§11.7) while `TRANSLATION_LLM_*` remain the translation-specific endpoint, key and model, independent of the tenant's AI switches). Platform defaults come from `TRANSLATION_*`; a tenant overrides with `translation.provider` (+ `translation.provider_base_url`, `translation.provider_credentials`, `translation.provider_model`) so it can point at its own DeepL account, LibreTranslate or model server. `inherit` takes the platform provider wholesale; a tenant that names a provider fills gaps from the platform only when the platform runs the same provider, and a tenant URL never receives the platform key. A provider missing what it needs (URL, key, model) resolves to `none`.

**Pipeline** (`createTranslator`, around every driver): same source and target → the text, no call; placeholders (`{{x}}`, `{x}`, `%s`, `%1$s`) and URLs — plus glossary terms for drivers without `supportsGlossary` (LibreTranslate, DeepL) — become opaque tokens `__MJ<n>__` and are restored afterwards; the `llm` driver receives the glossary in its prompt instead. The output is rejected (`TranslationError`, nothing stored, the job retries) when a token is lost or invented, a glossary term is missing from its fixed rendering, the answer is empty, or it is more than 3× (+40 characters) the source length.

**Modes** (tenant setting `translation.mode`): `off`, `on_demand` (default: a viewer clicks *translate*, result cached for everyone), `eager` (a job translates every new or changed field into `translation.target_locales`). A tenant whose effective provider is `none` behaves like `off`: no controls, nothing enqueued. `translation.glossary` maps terms to their fixed rendering (a term mapped to itself is never translated).

**Job.** `translation.translate { tenantId, entityType, entityId, field, targetLocale }` on the `translation` queue (fair per tenant, §12.5; enqueued with a `singletonKey` per field and locale). Every provider call — job, on-demand route, backfill — goes through one function (`translateField`): it reads the source on `ctx.db.write` (read-after-write), skips empty sources and same-language targets, returns the existing row when its `source_hash` matches (no provider call), keeps a `reviewed` row whose source changed (it shows as *stale*; never overwritten automatically), spends one call from the tenant's window (120 provider calls per minute per tenant across processes, `RateLimitStore`; a spent window throws so the job retries), calls the provider and upserts `status = machine` with the new hash. Human edits set `status = reviewed` with the reviewer id and the current hash. The task type `translation.backfill { entityTypes?, targetLocales?, since? }` (`translations.review`, schedulable, `sideEffects: true`) walks every registered field in id order in batches of 100 through the same function, waits out a spent rate-limit window, reports progress and gives up after 10 consecutive provider failures.

**API.** With `?translate=<locale>` the read routes of a translatable entity return the field as `{ text, locale, translations: { [locale]: { text, status, stale, provider, updatedAt } } }` (the plain string otherwise). `POST /v1/translations/{entityType}/{entityId}/{field} { targetLocale }` translates on demand and returns the row; its static policy is `session` because it serves every module, and the handler requires the entity's `readPermission` (a missing entity is `404` before any setting is consulted). `PUT …  { targetLocale, text }` submits a reviewed translation (`translations.review` + `readPermission`). `GET /v1/translations/review-queue?status=machine|stale|reviewed&targetLocale&entityType` lists translations with the current original next to them (`translations.review`; only fields the reviewer can read; `stale` is computed, so that filter scans up to 10 pages). `POST /v1/translations/health` is the settings page's "Test connection" (`settings.write`). The inbox adds `POST /v1/inbox/{id}/translate-reply { text }` (preview of the composer's "translate my reply to the contact's locale", `inbox.write`); sending with `original: { text, locale }` stores the translated text as the body in the contact's locale and the agent's own text as the `reviewed` translation into the agent's locale. Errors: `translation_disabled` (409), `translation_entity_not_allowed` (403), `translation_failed` (502), `translation_not_needed` (422); `/auth/me` reports `features.translation { enabled, mode, targetLocales }`.

**Panel.** `<TranslatableText>` renders the best available text for the viewer's locale (reviewed → machine → original), the origin badge (`original`, `machine`, `reviewed`, `stale`), *view original*, *translate now* and *edit translation*; with translation off it renders the original only. Forms save the original only. The *Translations* page is the review queue (side by side); the nav shows it only while translation is enabled.

**Search.** Text search runs over the original column and over `content_translations.text` for the viewer's locale; each result is tagged `searchMatch: original | translation`.

**Privacy.** Provider calls carry only the text, the locales and the tenant's glossary, never identifiers (asserted on the wire by the integration tests); requests go through `safeFetch`, and only the hosts of `platform.translation.libretranslate_url` and `platform.translation.llm_base_url` may resolve to private addresses, and only for a configuration that came entirely from the platform (`safeFetch` allow-lists by host name, not port, so a tenant URL on the same host could otherwise reach any internal service). The audit log records `translation.requested`, `translation.generated` and `translation.reviewed` with field, locales and provider, never the text. Tenants restrict which entity types may be sent to the provider at all with `translation.allowed_entities` (`*` = all).

---

## 16. Admin panel

### 16.1 Bootstrapping

- Build-time env (`VITE_*`, §5.5) defines API URL, tenancy mode/resolution, path prefix and base domain.
- At start the panel computes its **tenant slug** and **router basename**: `single` → basename `/`, slug `admin`; `multi` + `subdomain` → slug from `location.hostname`, basename `/`; `multi` + `path` → basename `/admin` or `<prefix>/<slug>`, slug parsed from the path; `both` → subdomain first, then path. In `multi` mode a URL that yields no slug (or one that fails the §6.3 pattern) renders a static *tenant not found* page instead of the router; nothing is requested from the API. The bare root `/` in `path`/`both` resolution redirects to `/admin` (the system tenant).
- `GET /public/config` returns non-secret runtime facts (supported locales, MFA methods enabled, Meta enabled, tenant name/branding, `translation` enabled, `ai: { enabled }` from `platform.ai.enabled`, `clientErrors: { enabled }` from `platform.log.client_errors_enabled`, `files: { maxUploadMb }` from `platform.storage.max_upload_mb`, `perf: { slowPageMs }` from `perf.slow_page_ms` with `0` meaning off, §17.5) before login. `GET /auth/me` after login returns user, tenant, permissions, locale, `impersonation` and feature flags, including the tenant's effective AI capabilities (§11.7).
- Every request carries `X-Tenant`, `X-Requested-With: mjolnir`, `Accept-Language`; `credentials: 'include'`.
- The home page reads `GET /v1/dashboard` (`session: true`, module `dashboard`): counts and recent audit entries, each section present only when `ctx.can()` allows the underlying read (`users.read`, `files.read`, `audit.read`), so the panel renders a card per section returned.

### 16.2 Structure

- Auth routes: login, MFA challenge, MFA enrolment (QR + manual key, email, WhatsApp), recovery code, forgot/reset password, accept invitation.
- Tenant app: dashboard, users, roles, API keys, audit log, settings (generated), files, email, jobs (tabs *System crons*, *Routine tasks*, *Tasks*, *Dead letters*, §12.6), inbox, channels, translations review queue, AI (*Settings*, *Playground*, *Interactions*, *Lessons*; only when `/public/config` reports `ai.enabled`, §11.7), profile & security (sessions, MFA methods, recovery codes).
- Platform app (only when `multi` and the user has `platform.*`): tenants list/detail (status, schema version, migrations, suspend, impersonate, delete), provisioning wizard, platform settings, crons (every key, overrides, run now, per-tenant state, §12.6), jobs and dead letters, encryption keys.
- Layout: shadcn/ui components, responsive sidebar, command palette, toasts, confirmation dialogs with step-up integration, persistent impersonation banner.
- Cleft Care EMR shell (plan/14, `design/source/*.dc.html`): the dark sidebar carries the brand, the **organization selector** (`features/emr/org-context.tsx`: a convenience filter persisted in `localStorage`, never a guard; the API applies the org scope), the clinical entries *Patients · Rounds · Reports* (+ *WhatsApp*, *Inbox*, *Translations* when allowed) and one *Admin* entry, then the Healing the Children and Rotary logos, the user with their specialties, the EN/ES switch and the "Developed by Globalnexo" credit. Every administration page above (users, roles, API keys, files, email, jobs, audit, settings, AI, channels, platform) is listed on `/admin` together with *Organizations*, *Catalogs*, *Protocols & follow-up* and *WhatsApp numbers & templates* (`useAdminItems` in `components/layout/nav-items.ts`); `/` opens Patients for clinical users and the dashboard otherwise. Theme colors follow `design/README.md`.

### 16.3 Data and forms

- TanStack Query for server state with the generated client (`packages/api-client`); mutations invalidate by resource key; optimistic updates only in the inbox.
- Forms with react-hook-form and the in-house `typeboxResolver` (`apps/adminpanel/src/lib/forms.ts`, over `@sinclair/typebox/value`) using the same schemas as the API; it maps TypeBox errors to the Ajv keyword the API would report so messages come from the `validation` catalog, and `applyServerErrors` maps the `errors[]` of a 422 Problem Details onto the fields. (`@hookform/resolvers/typebox` was dropped: its messages are the English strings of TypeBox.) Confirmation dialogs are the `useConfirm()` hook (`components/confirm-dialog.tsx`), which also hosts step-up when the action requires it.
- Tables: server-side cursor pagination, column visibility, saved filters in `localStorage`.
- SSE subscription hook (`useTenantEvents`) with reconnect and polling fallback.

### 16.4 Client error and performance reporting

`window.onerror`, `unhandledrejection` and an error boundary send `{ message, stack, url, userAgent, locale, release }` to `POST /v1/client-errors` (rate limited, `platform.log.client_errors_enabled`; the panel applies the flag from `/public/config`). The API writes them to `logs/panel.jsonl` with `service = panel` (§17). No PII beyond the authenticated user id.

The hook `usePagePerf` measures every route: navigation (Navigation Timing / `PerformanceObserver`, first document load only), first render of the route (from the router state change to the commit of the route element) and the time until the initial TanStack Query requests settle. `page` comes from the matched route's `handle.page`, so the pattern, never the URL, is reported. When a phase exceeds `perf.slowPageMs` from `/public/config` (`0` disables the hook) it sends `{ page, phase, durationMs, thresholdMs, url, release }` (`page` is the route pattern, `phase` is `navigation | render | data`) to `POST /v1/client-perf` (rate limited like `/v1/client-errors`, gated by `LOG_PERF_ENABLED`). The API decides with its own `perf.slow_page_ms` (the client's `thresholdMs` is informative) and writes the event as `panel.slow_page` with `service = panel` and the panel build as `clientRelease` to `logs/performance.jsonl` (§17.5). Both routes are public until Stage 3 (then they require a session) and, being state-changing, require `X-Requested-With: mjolnir`. No PII beyond the authenticated user id.

### 16.5 Dates and the settings page

**Date inputs.** Every date field in the panel (forms, filters, dialogs) uses `components/date-picker.tsx`; `<input type="date">`, `type="datetime-local"` and free-text dates are not used, because their look and format follow the browser, not the tenant.

- A field that holds a day uses `mode="date"` (`YYYY-MM-DD`); a field that holds a day and a time uses `mode="datetime"` (`YYYY-MM-DDTHH:mm`, with hour and minute selectors). Both are wall values; the caller converts to an instant (with the user's or the tenant's timezone) where the API needs one.
- A date that is usually far from today (birth date, founding date, document issue date) uses `kind="birthdate"`: it opens on the year grid, offers a year list covering 120 years plus 20-year jumps, and forbids days after today. Other fields keep year navigation (±1 year, the year list, the year grid) so no date is more than a few clicks away.
- Ranges (a *from* and *to* filter) bound each other with `min`/`max`. The audit log filter is the reference implementation.

**Display format.** Every date the panel prints goes through `useFormatters()` (`lib/format.ts`); nothing calls `toLocaleDateString`/`toLocaleString` or builds a date string by hand. Its shape comes from two tenant settings, delivered to every user in `/auth/me` as `display` (not only to holders of `settings.read`):

- `general.date_format`: `locale` (default; the reader's language decides) · `dd/MM/yyyy` · `MM/dd/yyyy` · `yyyy-MM-dd` · `dd.MM.yyyy`.
- `general.time_format`: `locale` (default) · `24h` · `12h`.

The date picker shows its value with the same format. Saving a `general.*` setting refetches `/auth/me`, so a change applies at once.

**Settings page.** The registry `group`s are shown as tabs of related groups (`SETTINGS_TABS` in `features/settings/schema.ts`): General · Security · Email · Messaging (`inbox`) · Translation · AI · System (`files`, `audit`, `jobs`, `performance`). A tab without visible settings is hidden; a group not listed falls into System, so a new module must add its group to the right tab (or a new tab with `settings.tabs.<name>` in `en` and `es`). The active tab is kept in `?tab=`.

---

## 17. Logging & observability

### 17.1 Logger

pino, JSON lines. Every line has: `time` (ISO), `level`, `service` (`api`, `worker`, `panel`, `script`), `env`, `release` (build metadata, not configuration: `MJOLNIR_RELEASE` set by CI to the commit or tag, else the package version), `requestId`, `tenant` (slug), `userId`, `msg`, and `err` (`type`, `message`, `stack`, `code`) when present. Client reports written on behalf of the panel carry the panel build as `clientRelease`. Redaction per §14.6. `LOG_PRETTY=true` adds a human-readable stdout transport in development; production writes JSON to stdout **and** to files.

### 17.2 Files

Three streams: **service**, **error** and **performance**; `panel.jsonl` collects client reports.

- `LOG_DIR/<service>.jsonl` — all levels ≥ `LOG_LEVEL` for that service. On disk pino-roll names the files `<name>.<n>.jsonl` (`api.1.jsonl`, `error.1.jsonl`, …); this document uses the bare name.
- `LOG_DIR/error.jsonl` — levels ≥ `error` from every service (one shared file, append).
- `LOG_DIR/performance.jsonl` — performance events from `api` and `worker` (and `panel.slow_page` reported by the panel), level `warn`, only when a configurable threshold is exceeded (§17.5). Gated by `LOG_PERF_ENABLED`.
- Rotation with `pino-roll`: size `LOG_ROTATE_MAX_SIZE_MB`, keep `LOG_ROTATE_MAX_FILES`; old files are not compressed (a log shipper or logrotate can). All streams run in-process through `pino.multistream` (no worker-thread transports) so `flushSync()` on the fatal path and `close()` on shutdown are deterministic.
- `uncaughtException` and `unhandledRejection` are logged at `fatal` with full context, then the process exits (the supervisor restarts it). Fastify's `onError` hook logs at `error` with the Problem Details `code`.
- Slow operations are written to the performance log (§17.5); the normal end-of-request line stays in the service log.

### 17.3 Health

- `GET /health/live` → `200` when the process is up.
- `GET /health/ready` → `200` when the system DB (and replica if configured), the store backend (Redis when required), storage and SMTP configuration checks pass; body lists each dependency with status and latency plus `stores.backend`, `config.hash`, `release`.
- Platform: `GET /platform/health/tenants` aggregates per-tenant DB reachability (`ok`/`error`/`skipped`, `latencyMs` integer), schema version against the required version and the last migration run; deleted tenants are omitted.

### 17.4 Path to Grafana

The compose profile `observability` (`SERVICES_OBSERVABILITY_ENABLED`) runs Loki, Grafana Alloy, Prometheus and Grafana; config lives under `infra/observability/*` (§4.2), see `docs/runbooks/logs-and-grafana.md`. Alloy tails `LOG_DIR/*.jsonl`, one target per file so `error.jsonl` and `performance.jsonl` (which mix entries from every service) get a fixed `stream` label (`api`, `worker`, `panel`, `script`, `error`, `performance`). Indexed labels stay low-cardinality (`service`, `env`, `level`, `stream`); everything else the JSON line carries (`tenantId`, `requestId`, `code`, `event`, `route`, `taskKey`, `cron`, `durationMs`, …) is promoted to Loki structured metadata instead of a label, so it stays queryable without a cardinality blow-up. Grafana is provisioned (not configured through the UI) with the Loki and Prometheus datasources and five dashboards: errors by tenant and code, request latency and status by route, jobs (failures and durations), auth (failed logins and lockouts), and performance (slow queries, requests, jobs and AI tokens from `performance.jsonl`). Production deployments point Alloy at the same files or ship stdout; either way the dashboards and datasources are provisioned from files, never edited by hand.

`GET /metrics` (public route, gated by a bearer token compared with `timingSafeEqual`; not registered at all when `LOG_METRICS_TOKEN` is empty) exposes Prometheus text format from an in-process `prom-client` registry (`apps/api/src/lib/metrics.ts`): `http_requests_total` / `http_request_duration_seconds` by route pattern, method and status; `db_queries_total` / `db_query_duration_seconds` by pool category (`system`, `system-replica`, `tenant` — never per-tenant, to keep cardinality bounded, unlike Loki's structured metadata); `jobs_total` / `job_duration_seconds` by `cron:<key>` / `task:<taskKey>` / `job:<name>` and outcome; and `job_queue_depth` by queue and state. The API runs on the host (not in compose, §4.2), so the containerized Prometheus scrapes it via `host.docker.internal`; its scrape config (`infra/observability/prometheus/prometheus.yml`, §5.5) is generated like `infra/.env` since it carries the bearer token.

Tracing is optional OpenTelemetry (`apps/api/src/lib/tracing.ts`), gated by `LOG_OTEL_EXPORTER_URL` (§5.3; empty = off, the default): when set, `startTracing(config, service)` registers a `NodeTracerProvider` with a `BatchSpanProcessor` exporting OTLP/HTTP to that URL, called once at boot in both `main.ts` and `worker.ts`. Spans are independent and flat, one per HTTP request, DB query or job run, rather than a nested parent/child tree — Fastify's `onRequest`/`onResponse` hooks run as separate callback invocations, not one continuous call stack, so `context.with()` has nothing to wrap without adopting an auto-instrumentation package, which is out of scope here. Instead every span carries `tenantId` and `requestId` as explicit attributes for correlation, the same convention `perf.record()` events and Loki structured metadata already use. Each duration is known only after the operation finishes, so spans are recorded retroactively (`startSpan` with a `startTime` computed from `durationMs`, then `end(endTime)` immediately). DB query spans are the one exception to the `tenantId`/`requestId` pair: the query listener (`QueryEvent` in `packages/db/src/types.ts`) is bound once globally at boot with no per-request context, so DB spans carry `tenantId` (parsed from the `tenant:<id>` pool label) but never `requestId` — the same pre-existing limitation that already applies to the `db.slow_query` performance event.

### 17.5 Performance log

**Purpose.** Answer "what was slow or expensive, where, for which tenant" without reading the service log: slow database queries, slow API requests, slow jobs and tasks, AI calls that are slow or burn many tokens, slow outbound HTTP calls and slow panel pages. Everything is always measured; a line is written only when a threshold is exceeded, so the cost per request is a comparison against an in-memory snapshot.

**Stream.** `LOG_DIR/performance.jsonl`, shared by `api` and `worker` like `error.jsonl` (in development also pretty-printed to stdout). Level `warn`, the fixed fields of §17.1 plus `event`, `durationMs` and `thresholdMs`. `LOG_PERF_ENABLED=false` (§5.3) disables the stream, the `/v1/client-perf` route and the panel hook; thresholds are not configuration keys.

**Thresholds** are platform settings of the registry (§11.4, group `performance`, `platform.settings.write`), changed at runtime from the panel without a restart and audited; in `single` mode they are managed through `/v1/settings` in the system tenant. Code defaults live in `PERF_DEFAULTS` (`apps/api/src/lib/perf.ts`) and apply from Stage 1 until the settings registry exists (Stage 4). Each process keeps a snapshot (`apps/api/src/lib/perf-settings.ts`): read at boot, refreshed every 60 s, and immediately when the in-process `appEvents` emits `platform:settings` for a `perf.*` key; from Stage 5 the `EventBus` (§12.1) forwards that event to the other processes so a change lands everywhere within one bus hop instead of one interval.

| Setting | Default | Event |
|---|---|---|
| `perf.slow_query_ms` | 500 | `db.slow_query` |
| `perf.slow_request_ms` | 2000 | `http.slow_request` |
| `perf.slow_job_ms` | 60000 | `job.slow`, `task.slow` |
| `perf.slow_page_ms` | 3000 | `panel.slow_page` |
| `perf.slow_outbound_ms` | 5000 | `outbound.slow` |
| `perf.ai_slow_ms` | 20000 | `ai.slow` |
| `perf.ai_max_tokens` | 8000 | `ai.high_tokens` (input + output) |

**Snapshot.** Hooks read `perf.thresholds()`, a process-level snapshot refreshed within 60 s from `CacheStore` and invalidated immediately by the `EventBus` topic `platform:settings`.

**Module** `apps/api/src/lib/perf.ts`: `PERF_DEFAULTS`, `perf.thresholds()`, `perf.record(event, fields, { logger? })` (compares against the threshold and writes through a dedicated pino logger whose only transport is `performance.jsonl`, plus stdout in development; the panel origin uses a second instance of the same stream bound to `service: panel`, because pino never dedupes bindings) and `perf.time(event, fn)`. Every emitter goes through `perf.record`; nothing else writes to the stream.

| Event | Fields | Emitter |
|---|---|---|
| `db.slow_query` | `sql` (normalized, never with parameters, §14.6), `pool` (`primary`, `replica`), `rows` | the single `onQuery` hook of `DbRouter` (§7.2), `pg` and `mysql2` alike |
| `http.slow_request` | `method`, `route` (pattern, not URL), `status`, `dbMs`, `dbQueries` | Fastify `onResponse` hook (§4.5) |
| `job.slow`, `task.slow` | `job`, `queue`, `attempt`, `taskKey`, `taskId` | the worker run wrapper (§12.6) |
| `ai.slow`, `ai.high_tokens` | `taskKey`, `provider`, `model`, `inputTokens`, `outputTokens`, `thresholdTokens`, `interactionId` | the AI runner on every call (§11.7) |
| `outbound.slow` | `host`, `method`, `status` | `safeFetch` (§14.5) |
| `panel.slow_page` | `page`, `phase` (`navigation`, `render`, `data`), `url`, `clientRelease`, `service = panel` | the API on `POST /v1/client-perf` (§16.4) |

**Retention and shipping.** Rotated with `pino-roll` like the other files (§17.2); Alloy tails it with the rest of `LOG_DIR/*.jsonl` and extracts `event`, `route` and `taskKey` for the "Performance" dashboard (§17.4). `docs/perf.md` documents every threshold and how to tune it.

---

## 18. Testing strategy

### 18.1 Layers

| Layer | Tool | Location |
|---|---|---|
| Unit (pure logic, schemas, crypto, config parser) | Vitest | next to the source |
| Integration (repositories, services, routes) | Vitest + real database (testcontainers, or the compose DB with a fresh database per test file) | `apps/api/test/integration/` |
| Isolation suite | Vitest | `apps/api/test/isolation/` |
| Connector contract tests | Vitest + `undici` `MockAgent` with recorded Meta fixtures | `packages/integrations/test/` |
| AI provider contract tests | Vitest + `undici` `MockAgent` with recorded provider fixtures | `packages/ai/test/` |
| Panel components and hooks | Vitest + Testing Library | `apps/adminpanel/src/**/*.test.tsx` |
| End-to-end smoke (login, MFA, invite, upload, inbox) | Playwright (optional, `pnpm test:e2e`) | `apps/adminpanel/e2e/` |

### 18.2 Fixtures

`apps/api/test/support/` builds an app instance with an in-process config, creates tenants (`single` and `multi` modes), users with roles and API keys, and exposes `asUser(tenant, user)` / `asKey(key)` request helpers. Emails go to a fake `Mailer`; storage uses a temp `local` root; jobs run inline when `runJobsInline()` is enabled.

### 18.3 Isolation suite (mandatory)

Every `/v1/*` route MUST be registered in the isolation manifest (`apps/api/test/isolation/manifest.ts`) with a factory that creates a resource in tenant A (and, for a resource without a list route to read it back from, a `snapshot` function that serializes it for the before/after comparison). The suite then, for each route, calls it as tenant B (user and API key) with tenant A's ids and expects `404`/`403` and no rows touched; calls it with `X-Tenant: A` from tenant B's session and expects `403 tenant_mismatch`; and checks that cache keys, storage keys and job payloads created during the test are prefixed with the right tenant. A route missing from the manifest fails the suite: `app.routeTable` (filled by the route-policy plugin) is compared with the manifest by a test that exists from Stage 2 on, before the suite runner itself.

The manifest includes `/v1/crons/*`, `/v1/scheduled-tasks/*`, `/v1/tasks/*`, `/v1/task-types`, `/v1/ai/*`, `/v1/translations/*`, `/v1/client-errors` and `/v1/client-perf` (§12.6, §11.7, §16.4). The suite also covers the scheduler: a routine of tenant A never runs with a `ctx` of tenant B; tenant B cannot see or cancel tenant A's tasks; a foreign `X-Tenant` on `/v1/crons/*` answers `403`; `POST /platform/crons/:key/run { tenantId }` enqueues the job with exactly that `tenantId` (without `tenantId` it fans out to every active tenant and answers `202` with one run per tenant).

### 18.4 Coverage and gates

CI runs `./script/reconfigure.sh` with `MJOLNIR_ASSUME_DEFAULTS=1` (proves the generators on a clean checkout), then lint, typecheck, `pnpm format:check` (Prettier; Markdown is excluded through `.prettierignore`), unit + integration + isolation, `pnpm i18n:check`, `pnpm config:validate` against the example, and OpenAPI drift (`pnpm openapi:emit` produces no diff). Coverage thresholds: 80 % lines on `packages/*`, 70 % on `apps/api`.

### 18.5 Dialect matrix

Once MariaDB is implemented (Stage 10) the integration and isolation suites run twice in CI (`DB_DRIVER=postgres`, `DB_DRIVER=mariadb`), and a job compares that both migration folders produce the same schema version.

---

## 19. Local development & operations

### 19.1 First run

```
git clone … mjolnir.js && cd mjolnir.js
./script/reconfigure.sh        # answers become mjolnir.config; installs, generates, migrates, seeds
./script/service.sh start      # infra + api + worker + panel
./script/service.sh status
```

Open `APP_URL` (default `http://localhost:5173`). Mailpit UI at `http://localhost:8025`. API docs at `http://localhost:5173/api/docs`.

Without Node on the machine, `./script/dev.sh setup` then `./script/dev.sh start` run the same scripts inside a container (`infra/dev/`: Node 24, MariaDB and Mailpit on the container's 127.0.0.1, polling file watchers for Windows bind mounts, one volume per `node_modules`); same URLs. `./script/dev.sh pnpm <args>` runs any command of §19.3 inside it. See `docs/runbooks/local-release.md`.

### 19.2 Multi-tenant locally

Path mode works out of the box: `http://localhost:5173/admin` and `http://localhost:5173/site/<slug>`. Subdomain mode uses `APP_BASE_DOMAIN=localhost` and `http://admin.localhost:5173`, `http://<slug>.localhost:5173` (modern browsers resolve `*.localhost` to loopback). In development the Vite dev server proxies `/api` to the API, so panel and API are always same-origin locally. Vite's own CORS handling is off (`server.cors: false`): it would answer `/api` preflights itself without `Access-Control-Allow-Credentials`, so the API's allow-list (§14.2) decides, as behind the production reverse proxy. Vite prints `http://127.0.0.1:<port>` as its local URL, but the panel only works at `APP_URL` (from another host its API calls are cross-site and the `SameSite` session cookie is never set), so the dev server redirects page loads on a loopback IP to `APP_URL`; `./script/service.sh status` prints that URL.

### 19.3 Everyday commands

| Command | Purpose |
|---|---|
| `pnpm dev` | Runs api, worker and panel in the foreground through Turborepo (alternative to `service.sh`) |
| `pnpm build` · `pnpm test` · `pnpm lint` · `pnpm typecheck` · `pnpm format` · `pnpm format:check` | Standard pipeline |
| `pnpm test:isolation` · `pnpm test:e2e` | Focused suites |
| `pnpm db:generate:tenant` · `pnpm db:generate:system` · `pnpm db:migrate:system` · `pnpm db:migrate:tenants` · `pnpm db:status` · `pnpm seed` | Data layer (§8.2) |
| `pnpm openapi:emit` | Regenerate `openapi.json` and the client |
| `pnpm i18n:check` | Missing/unused translation keys |
| `pnpm config:validate [file] [--strict]` · `pnpm config:generate [file]` | Configuration (§5.4); `[file]` is relative to the repository root; normally invoked by `reconfigure.sh` |

### 19.4 Runbooks (`docs/runbooks/`)

`first-deploy.md`, `provision-tenant.md`, `suspend-restore-tenant.md`, `rotate-encryption-keys.md`, `restore-from-backup.md`, `meta-app.md`, `switch-tenancy-mode.md`, `switch-resolution-topology.md`, `enable-redis.md`, `enable-readonly-replica.md`, `logs-and-grafana.md`, `deploy-production.md`, `local-release.md`.

### 19.5 Backups

The starter does not implement backups; the runbook documents `pg_dump`/`mariadb-dump` per tenant (iterate the registry), storage sync and the restore procedure that re-registers a tenant DSN.

---

## 20. Roadmap

Not in v1, in rough priority order:

1. Bring-your-own Meta App per tenant (tenant-level `META_*` in settings, per-tenant webhook paths).
2. SSO: OIDC (Google, Microsoft Entra) and SAML per tenant; passkeys (WebAuthn) as an MFA method and as passwordless login.
3. `kms` key provider (AWS KMS, GCP KMS, Vault) for `packages/crypto`.
4. Prometheus metrics and OpenTelemetry traces by default.
5. Additional storage drivers (Azure Blob, GCS) and translation providers (Google, Azure, local Transformers.js models).
6. Billing and usage metering per tenant.
7. Multi-region tenant placement.
8. Public sign-up with tenant self-service creation.
9. Email notifications on task failure and outbound-webhook task types.
10. AI: streaming responses, fine-tuning, RAG and embeddings over exported datasets, a compose profile with a local model server, an agent with persistent memory.
