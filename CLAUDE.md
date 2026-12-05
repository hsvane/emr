# CLAUDE.md — Cleft Care EMR

Cleft Care EMR: web clinical records for cleft lip and palate programs. Pilot: Rotary Club Sirari (Santa Cruz de la Sierra, Bolivia) + Healing the Children Southeast (US). Multi-organization from day one.
Built on our platform starter (internal codename **Mjolnir**: it survives only in identifiers such as `@mjolnir/*`, `mjolnir.config`, `MjolnirConfig`; never rename them piecemeal): React admin panel (`apps/adminpanel`) + Fastify API and worker (`apps/api`), pnpm + Turborepo monorepo, Postgres or MariaDB.
Single-tenant by default, multi-tenant (database per tenant) by configuration. Everything in this repo is written in English; the product is multilingual (`en` default, `es` complete).

Two specs:
- **Product** (source of truth for *what*): `docs/product/SPEC.md` (functional spec), `docs/product/DATA-MODEL.md`, `docs/product/ROADMAP.md`, `docs/product/requirements/patient-data.md`, wireframe `design/EMR-System-Wireframe-v2.html` (9 screens, EN/ES), reference data `packages/db/seed-data/reference-data.json`, UI glossary `packages/i18n/glossary-en-es.json`, standards in `docs/standards/` (US Core 9.0.0, ICD-10-CM 2027).
- **Platform** (source of truth for *how*): `spec.md`. Section references below are `§N` of that file. Where the product docs assume another stack (the handoff mentioned CodeIgniter/PHP), the platform wins.

The implementation plan lives in `plan/` (one file per stage; the EMR stages start at `14-*`); when you finish a task, tick its checkbox in the stage file and keep `spec.md` in sync with any decision you change.

## Product rules (non-negotiable)

- **US standards**: model aligned with HL7 FHIR US Core 9.0.0; diagnoses in ICD-10-CM. When something local does not fit, document the difference and apply the standard.
- **Organizations are rows, not tenants**: every clinical table has `organization_id`; access is filtered in the repository/service layer through the org scope (`apps/api/src/lib/org-scope.ts`), never only in the panel. A partner org (HTC) sees the local orgs linked to it; `orgs.all` sees everything.
- **Specialty permissions**: everyone sees every chart tab; a specialist edits only the tab of their own specialties (enforced in the service).
- **Never lose track**: every active patient has an open next step; `on_hold` requires a coded reason and creates a next step.
- **Photos, videos and consents are suggested, never required**: warn, never block.
- **Minors (< 18)**: at least one legal-guardian contact to save.
- **Audit** every change (who, when, previous value) via `ctx.audit()` — this is FHIR `Provenance`.
- **Structured data as codes** (ICD-10, HL7 RoleCode, ISO 3166-2, own lists) with per-language labels; free text stores the original and its locale and is translated through §15.4.
- **Mobile-first**: registration and screening are used on phones; web only, no native app.
- **Translation privacy**: only the note text goes to the translation provider (Groq), never patient names or identifiers.
- **WhatsApp (Baileys)**: always respect the per-number rate limit (N messages every X s + jitter) and the "BAJA" opt-out.
- Show the Healing the Children and Rotary logos (`design/assets/`) and the credit "Developed by Globalnexo" linking to https://www.globalnexo.com/.
- No real patient data in the repo, logs or fixtures; seeds use the invented patients of `docs/product/SPEC.md` §23.
- Open items (do not invent): fund accounting, HTC daily plan format, real procedure durations, ONC certification (`docs/product/SPEC.md` §22).

## Where to look (`spec.md`)

| Topic | Section |
|---|---|
| Purpose, maxims (security > performance > flexibility), modes | §1 |
| Repository layout, processes, topologies, request lifecycle | §4 |
| `mjolnir.config` keys, generated files, `reconfigure.sh`, `service.sh` | §5 |
| Tenancy: modes, resolution, `ctx`, provisioning, impersonation, isolation | §6 |
| Data layer: dialect-agnostic tables, `DbRouter`, `TenantDbManager`, all tables | §7 |
| Migrations and deployment order | §8 |
| Sessions, login, MFA, step-up, API keys, RBAC catalog | §9 |
| API conventions: route scopes, schemas, Problem Details, pagination | §10 |
| Core modules: users, roles, audit, settings registry, files, email, AI capabilities | §11 |
| Stores (`SessionStore`, `CacheStore`, …), jobs, crons, scheduled tasks, SSE | §12 |
| Meta integrations: OAuth, webhooks, inbox (publishing removed) | §13 |
| Security controls and threat model | §14 |
| i18n and user-generated content translation | §15 |
| Panel structure, forms, date pickers and formats, settings tabs, client error reporting | §16 |
| Logging (service, error, performance streams), health, Grafana path | §17 |
| Testing layers and the mandatory isolation suite | §18 |
| Local development, commands, runbooks | §19 |

## Commands

```
./script/reconfigure.sh                 # interactive setup; rewrites every generated file, installs, migrates, seeds
./script/service.sh start|stop|status   # dev services (infra, api, worker, panel); also restart, logs
pnpm dev | build | test | lint | typecheck
pnpm test:isolation                     # cross-tenant isolation suite
pnpm db:generate:tenant | db:generate:system
pnpm db:migrate:system | db:migrate:tenants | db:status | seed
pnpm openapi:emit                       # regenerate openapi.json + typed client
pnpm i18n:check                         # missing/unused message keys
pnpm config:validate | config:generate  # normally run by reconfigure.sh
./script/dev.sh setup|start|smoke|pnpm … # same dev environment in Docker, for machines without Node
./script/local-release.sh               # rehearse a production release on a Docker replica of the host + smoke test
```

## Agent delegation

When delegating work to the Agent tool, pass `model: "haiku"` for simple, mechanical subagent tasks: single targeted lookups, running one command and summarizing its output, small single-file edits with an obvious answer, or repetitive checks with no architectural judgment involved. Leave the model unset (inherits the default) for anything requiring multi-file synthesis, design/architectural tradeoffs, or judgment about this codebase's tenancy, security, or schema rules — those need the stronger model.

## Skills policy

- If a task reveals a **recurring, non-critical, domain-specific procedure** — a workflow someone would redo occasionally, e.g. onboarding a tenant, migrating data from an external system, generating a specific report, wiring up a new integration — and no skill covers it yet, create one under `.claude/skills/<name>/` (use the `skill-creator` skill) in the same change, and point to it from the relevant `spec.md`/`plan/` section.
- Never turn a security, compliance, or tenancy guardrail into a skill. Those stay in this file's Hard rules (or, better, get enforced in code/schema) — a skill only applies when invoked, and a missed invocation means the rule silently didn't apply. This matters most for domains with regulated data (e.g. if this starter is used for a clinical-records system, all patient-data-access rules are guardrails, not skills).
- When an existing skill's underlying workflow changes (steps, files touched, commands), update the skill in the same change so it never drifts from the code it describes.
- If a skill should exist but you're not in a position to create it (ambiguous scope, needs product/security sign-off, etc.), don't silently skip it — say so and name what the skill would cover, so the user can decide.

## Architecture pointers

- API module = `apps/api/src/modules/<name>/{routes,service,repository,schemas,jobs,index}.ts`; `jobs.ts` declares job handlers, crons (`defineCron`) and task types (`defineTask`) (§12.6). Panel feature = `apps/adminpanel/src/features/<name>/`.
- Every request has `request.ctx` (§6.4): tenant, `db` (`read`/`write`/`transaction`), principal, permissions, locale, `audit()`, pre-bound `jobs`, `cache`, `storage`, `log`.
- Route scopes (§10.1): `/health/*`, `/auth/*`, `/v1/*` (tenant), `/platform/*` (multi mode only), `/webhooks/*`, `/files/*`, `/public/config`, `/docs`, `/metrics`.
- Schemas (TypeBox) and the permission and settings catalogs live in `packages/schemas` and are shared with the panel.
- Tables are defined once with the dialect-agnostic builders in `packages/db/src/dsl` (§7.1); `schema/tenant/*` exists in every database, `schema/platform/*` only in the system DB.
- Stores and drivers are interfaces selected at boot (§12.1): Redis when `REDIS_URL` is set, SQL implementations otherwise.
- Message catalogs: `packages/i18n/messages/<locale>/*.json`; `en` is the source of truth, `es` must stay complete.
- Configuration: `mjolnir.config` (root, gitignored) → `packages/config` → generated `.env` files (§5.5).

## Hard rules

1. **Settings first, `.env` last.** A new configuration option is a setting in the registry (`packages/schemas/src/settings.ts`, platform or tenant scope; secrets encrypted, §11.4) by default. It goes into `mjolnir.config` (and so the `.env` files) only when it is essential there: needed before the database is reachable (DB/Redis DSNs, tenancy topology, public URLs), a root secret (encryption keys, state secret), a network/SSRF guard (trust proxy, CORS, `AI_ALLOW_HOSTS`), logger bootstrap, or dev services. If someone asks to put an option in the `.env` that could live in settings, push back: remind them the goal is a short, simple `.env`, and do it only if they confirm with a reason. `mjolnir.config` is the only source of what does stay: never edit a generated file (they carry a `GENERATED` header); a new key means `mjolnir.config.example`, the schema in `packages/config`, the generator that feeds the consumer, §5.3 **and `script/reconfigure.sh`** (prompts, defaults, generated secrets, written keys) in the same change — any add, remove, rename or move of a key updates `reconfigure.sh` too. Then run `./script/reconfigure.sh`.
2. Never touch tenant data without `ctx`. No global Drizzle instance, no repository function without a `Db` from `ctx.db`.
3. Never authorize by a tenant id or slug supplied by the client. The session or API key decides the tenant; the hint is only validated against it (§6.3).
4. Reads use `ctx.db.read`, writes and read-after-write use `ctx.db.write` or `ctx.db.transaction` (§7.3). `ctx.db.primary` needs a justifying comment.
5. No Postgres-only features in shared code (§7.1): no `jsonb` operators, arrays, `RETURNING` on update/delete, `LISTEN/NOTIFY`, advisory locks, `ILIKE`. Dialect-specific code lives in `packages/db/src/dialects/*`.
6. Every route declares request and response schemas with TypeBox and a static `permission` (or is explicitly public). Responses are serialized from the schema.
7. Secrets at rest go through `packages/crypto` with an AAD of table, column and row id (§14.4). Secrets never appear in logs, responses or the panel `.env`.
8. Every mutation writes an audit entry via `ctx.audit()` in the same transaction (§11.3). `audit_log` is append-only.
9. Every user-facing string, including API error titles and emails, comes from the i18n catalogs (§15.2). Add `en` and `es` together.
10. No SQL built by string interpolation. Use Drizzle or the parameterized helpers in `packages/db/src/sql`.
11. Migrations are expand/contract (§8.4) and committed for both dialect folders once Stage 10 exists.
12. Every tenant-scoped route is registered in the isolation manifest (§18.3). A route missing from it fails CI.
13. Errors go through the logger (`ctx.log` or the module logger), never `console.*`. Unexpected errors are rethrown, not swallowed.
14. Every job payload carries `tenantId`; handlers are idempotent (§12.5). Outbound HTTP, AI provider calls too, goes through `safeFetch` (§14.5).
15. New dependencies need a one-line justification in the PR description. Prefer the libraries already chosen in §4.1.
16. Do not write code that only works in one tenancy mode or one resolution topology; test both when the change touches routing, cookies or URLs.
17. Every date field in the panel uses `DatePicker` (`components/date-picker.tsx`): `mode="date"` for a day, `mode="datetime"` for a day and time, `kind="birthdate"` for dates far in the past (fast year navigation). Never `<input type="date">`/`datetime-local`. Every printed date goes through `useFormatters()`, which applies the tenant's `general.date_format`/`general.time_format` (§16.5).
18. New settings go in a tab of the settings page: add their `group` to `SETTINGS_TABS` next to related groups (§16.5).

## Branches and releases

- `develop` is the main branch: all work is committed and pushed there.
- `production` is updated **only from `develop`**, by fast-forward, and never committed or pushed to directly: no hotfixes, cherry-picks or merges from other branches. A fix lands on `develop` first, then goes to `production`:
  `git checkout production && git merge --ff-only develop && git push origin production && git checkout develop`
- Every push to `production` deploys to the production host (`.github/workflows/cd.yml`, runbook `docs/runbooks/deploy-production.md`).
- Before pushing `production`, run `./script/local-release.sh`: it releases the tree on a local replica of the host with the same `deploy/package.sh` → `deploy/ship.sh` → `deploy/release.sh` as CD and must end with `smoke: N/N passed` (`docs/runbooks/local-release.md`). A change to the release path (`deploy/*`, `cd.yml`) is verified there first.

## Working on a stage

- Read `plan/00-overview.md`, then the stage file. Implement in the order of its checklist; each task is meant to be one reviewable change.
- Before marking a stage done, run its acceptance criteria literally (commands and expected results are listed there).
- If a task reveals that `spec.md` is wrong or incomplete, fix `spec.md` in the same change and mention the section in the commit message.
- Keep `mjolnir.config.example` and `spec.md` §5.3 identical in keys and defaults.
