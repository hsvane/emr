# Plan overview

Cleft Care EMR is built in twelve stages. Each stage is a file in this directory and follows the same template:

**Goal · Scope · Depends on · Tasks (checklist) · Deliverables · Acceptance criteria · Out of scope · Spec refs (§)**

`§N` always refers to a section of `spec.md`. Tick tasks (`- [x]`) as they are completed; a stage is done when every acceptance criterion passes literally.

## Vision

A reusable starter: React admin panel + Fastify API + worker, with authentication, RBAC, MFA, audit, settings, files, email, jobs and Meta integrations ready on day one. It runs as a single organization by default and becomes multi-tenant (database per tenant) with one configuration change. Postgres is the reference database; MariaDB is selectable. Redis is optional; everything works on the database alone. The whole system is configured from one file, `mjolnir.config`, and operated in development by two scripts.

## Decisions that every stage must respect

| Decision | Where |
|---|---|
| Security > performance > flexibility | §1.3 |
| `mjolnir.config` is the only source of truth; generated files are never edited | §5 |
| `TENANCY_MODE=single` by default; `multi` needs no data migration | §6.1 |
| Tenant resolution by `subdomain`, `path` or `both`; session is the authority | §6.3 |
| Everything tenant-scoped goes through `ctx` | §6.4, §6.7 |
| Dialect-agnostic table layer; no Postgres-only features in shared code | §7.1 |
| `DbRouter`: reads on replica when configured, writes and read-after-write on primary | §7.3 |
| Stores have `sql` and `redis` implementations chosen at boot | §12.1 |
| Storage drivers `local` and `s3` | §11.5 |
| Tenant SMTP plus platform SMTP with an explicit fallback flag | §11.6 |
| MFA: TOTP (QR), email OTP, WhatsApp OTP, recovery codes; step-up | §9.4, §9.5 |
| Impersonation is a tenant session under tenant rules, audited on both sides | §6.6 |
| Service, error and performance log streams to files from Stage 1; thresholds are platform settings; Grafana in Stage 9 | §17 |
| Original user text is immutable; translations are derived and cached | §15.4 |
| AI is opt-in per tenant and per capability; every call is recorded; learning = feedback + lessons | §11.7 |
| All docs, code and comments in English; product in `en` and `es` | §1.6, §15.2 |

## Stage map

| Stage | File | Summary | Status |
|---|---|---|---|
| 1 | `01-foundation.md` | Monorepo, `packages/config`, `mjolnir.config.example`, scripts, compose, logging, hello API and panel, CI | done 2026-09-19 |
| 2 | `02-data-layer.md` | `packages/db`: DSL, schema groups, migrations, CLI, `DbRouter`, `TenantDbManager`, `ctx`, single mode, audit table | done 2026-09-19 |
| 3 | `03-auth-rbac-mfa.md` | Sessions, login, invitations, reset, API keys, RBAC, MFA, step-up, auth screens | done 2026-09-20 |
| 4 | `04-core-modules.md` | Settings registry, files, email, users/roles/audit UI, complete `en`/`es` catalogs | done 2026-09-20 |
| 5 | `05-jobs-realtime.md` | `JobQueue`, `EventBus`, `CacheStore`, `RateLimitStore`, `LockProvider`, worker, scheduler, crons, scheduled tasks, SSE | done 2026-09-20 |
| 6 | `06-multitenant.md` | Multi mode: registry, provisioning, resolution, per-tenant cookies, impersonation, platform panel, isolation suite | done 2026-09-20 |
| 7 | `07-integrations-messaging.md` | Meta OAuth, webhooks, inbox, outbound, WhatsApp templates, token lifecycle, WhatsApp OTP | done 2026-09-21 |
| 8 | `08-integrations-publishing.md` | Facebook and Instagram publishing, scheduling, insights, calendar | removed 2026-11-30 — not used by Cleft Care EMR (was done 2026-09-21) |
| 9 | `09-observability-hardening.md` | Loki/Alloy/Grafana, metrics, security review, load tests, deployment docs | done 2026-09-22 |
| 10 | `10-mariadb.md` | MariaDB dialect, migrations, SQL queue, polling bus, CI matrix | done 2026-09-23 — acceptance run on a real MariaDB 11 (511/511); fixed the SQL queue, polling bus and `rowCount` defects it found |
| 11 | `11-content-translation.md` | `packages/translation`, providers, detection, `content_translations`, jobs, UI, inbox dogfooding | done 2026-09-22; MariaDB verified 2026-09-23 |
| 12 | `12-ai.md` | `packages/ai`, providers, AI task types (vision, STT, TTS, agent chat), interactions, feedback, lessons, AI panel | checklist done 2026-09-22; acceptance run not recorded |
| 13 | `13-runtime-settings.md` | Settings first: platform configuration (SMTP, storage, Meta, translation, AI, policies) moves from `mjolnir.config` to platform settings; live snapshot; legacy import in `reconfigure.sh` | checklist done 2026-09-23; acceptance 3–4 pending a run of `reconfigure.sh` on a real checkout |
| 14 | `14-emr-foundation.md` | Cleft Care EMR: organizations as rows, org scope, specialties, catalogs, ICD-10-CM, EMR roles | API done 2026-12-01; panel and demo seed pending |
| 15 | `15-emr-patients.md` | Patients, contacts, candidacy, next steps, smart lists, clinical records | API done 2026-12-01; panel pending |
| 16 | `16-emr-rounds.md` | Surgery rounds, screening, OR planning, daily OR plan | API done 2026-12-01; panel pending |
| 17 | `17-emr-postop.md` | Post-op, discharge follow-ups, review days, protocols | API done 2026-12-01; panel pending |
| 18 | `18-emr-whatsapp.md` | WhatsApp group messages (Baileys), rate limit, BAJA | API done 2026-12-01; Baileys driver and panel pending |
| 19 | `19-emr-reports.md` | Program reports, contact export; ICHOM and fund accounting blocked | program report done 2026-12-01 |

## Dependency graph

```
1 → 2 → 3 → 4 → 5 → 6 → 7 → 8
            ↘   ↘        ↘
             12 (needs 4, 5)           11 (needs 5, 7, 12)
                 9 (needs 5, 6)
                 10 (needs 5, 6)
```

- Stages 1–8 are sequential.
- Stages 9 and 10 depend on 5 and 6 and can run in parallel with 7 and 8.
- Stage 12 depends on 4 and 5 and can run in parallel with 6–10.
- Stage 11 depends on 5, 7 and 12 (the inbox is its first consumer; its `llm` driver is built on `packages/ai`).

## Definition of done (global)

- `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:isolation` pass.
- `pnpm i18n:check` reports no missing keys in `en` or `es`.
- `pnpm openapi:emit` produces no diff.
- `pnpm config:validate` passes against `mjolnir.config.example`.
- `./script/reconfigure.sh` followed by `./script/service.sh start` brings up a working system from a clean clone.
- `spec.md` reflects every decision made during the stage; `CLAUDE.md` stays under 150 lines.
- Every new tenant-scoped route is in the isolation manifest (§18.3) from Stage 6 on; before Stage 6 the manifest is still maintained so the suite has full coverage when it is switched on.

## Working agreements

- One task of a checklist is one reviewable change where possible.
- Config keys are added to `mjolnir.config.example`, `packages/config` and `spec.md` §5.3 in the same change.
- Tables are added to the DSL schema, both migration folders (from Stage 10 on) and `spec.md` §7.5/§7.6 in the same change.
- Anything that cannot be finished in its stage is written down in the stage file under *Carried over* with the reason, never silently dropped.
