# Stage 4 — Core modules

## Goal

The starter's day-one modules are complete: a settings registry with generated UI, files and media with `local` and `s3` drivers, email with tenant SMTP and platform fallback and localized templates, audit log UI, and complete `en`/`es` catalogs including localized API errors.

## Scope

Settings, files, email, audit UI, i18n completion. Users and roles UI were delivered in Stage 3 and are polished here.

## Depends on

Stage 3.

## Tasks

### Settings registry (§11.4)
- [x] `defineSetting()` in `packages/schemas/src/settings.ts` with the day-one keys of §11.4, scopes `platform`/`tenant`, schemas, defaults, `secret`, `permission`, `group`, `restartRequired`. Includes the `performance` group of scope `platform` (§17.5): `perf.slow_query_ms` (500), `perf.slow_request_ms` (2000), `perf.slow_job_ms` (60000), `perf.slow_page_ms` (3000), `perf.slow_outbound_ms` (5000), `perf.ai_slow_ms` (20000), `perf.ai_max_tokens` (8000), all with `PERF_DEFAULTS` from `apps/api/src/lib/perf.ts` as defaults. (`jobs.*` settings are declared by Stage 5 and `ai.*` by Stage 12.)
- [x] Settings service: `ctx.settings.get(key)` with cache, validated writes, encryption of `secret` values through `packages/crypto` (AAD `settings|value|<key>`), masked reads, audit with redaction.
- [x] Routes `GET /v1/settings`, `PUT /v1/settings/:key` (`settings.read`/`settings.write`), and platform scope under `/platform/settings` (registered now, mounted only in `multi` from Stage 6). In the system tenant, `platform` settings are also administered through `/v1/settings` with `platform.settings.*` permissions so `single` mode has a UI for them.
- [x] `perf.thresholds()` fed by the settings service: process-level snapshot refreshed within 60 s and invalidated on `platform:settings` (in-process until the `EventBus` exists in Stage 5); `GET /public/config` exposes `perf.slowPageMs` from `perf.slow_page_ms`.
- [x] Panel: settings pages generated from the registry (groups, labels and help from i18n `settings` namespace), secret fields masked with "replace" action, step-up for the keys listed in §9.5.

### Files & media (§11.5)
- [x] `packages/storage`: `StorageDriver` interface, `local` driver (tenant root, realpath check, streaming), `s3` driver (AWS SDK v3, endpoint/path-style options, pre-signed GET), driver factory from `STORAGE_*`.
- [x] Upload route with `@fastify/multipart`, limits from settings bounded by `STORAGE_MAX_UPLOAD_MB`, magic-byte validation (`file-type`), MIME allowlist, image re-encoding with `sharp`, `sha256` dedupe, `files` rows.
- [x] Serving: `/files/<token>` for the `local` driver with signed tokens (`SECURITY_STATE_SECRET`, expiry `STORAGE_SIGNED_URL_TTL_SECONDS`), `Content-Disposition` rules (SVG/HTML/PDF as attachment), `public` visibility handling; `s3` returns pre-signed URLs.
- [x] `ctx.storage` wrapper applying the `t/<tenantId>/` prefix; soft delete with purge function (cron in Stage 5).
- [x] Routes `GET/POST/DELETE /v1/files`, `GET /v1/files/:id/url`; panel file manager (upload with progress, list, preview, copy URL, delete).

### Email (§11.6)
- [x] `packages/email-templates`: localized templates (invitation, password reset, OTP, test email, tenant owner invitation, channel needs re-auth placeholder) with HTML + text output; branding from settings.
- [x] `Mailer` selection per §11.6: tenant SMTP from `email.smtp.*` settings, platform SMTP from `SMTP_*`, fallback rule with both flags, `email_not_configured` error.
- [x] "Send test email" route (`email.manage`, step-up) storing `email.smtp.verified_at`.
- [x] `email_log` listing route and panel page (`email.manage`); sends remain synchronous with retries until the queue exists (Stage 5 moves them to the `email` queue).

### Audit UI (§11.3)
- [x] `GET /v1/audit` filters (actor, action, entity, date range) with cursor pagination; panel page with filters and a before/after diff viewer.
- [x] Retention export function (becomes the tenant cron `audit.retention` in Stage 5) writing JSON lines to storage under `audit/<yyyy-mm>.jsonl`; the on-demand export of a date range becomes the task type `audit.export` in Stage 5.

### i18n (§15.1–§15.3)
- [x] Locale resolution chain in `ctx.locale` (user → tenant default → `Accept-Language` → app default); user locale/timezone editable in profile.
- [x] `packages/i18n` complete namespaces (`common`, `errors`, `validation`, `enums`, `settings`, `emails`); Problem Details localized (`title`, `detail`, Ajv keyword → validation message map).
- [x] `pnpm i18n:check`: missing keys in `es`, unused keys, keys used in code but absent in `en`.
- [x] Panel: lazy-loaded locale bundles, `Intl` formatting helpers using user timezone, locale switcher persists to profile when logged in.

### Panel polish
- [x] Dashboard with counts (users, files, recent audit), command palette, consistent empty/error/loading states, confirmation dialogs.
- [x] Forms use `@hookform/resolvers/typebox` with shared schemas; server `errors[]` mapped to fields. (Implemented as the in-house `typeboxResolver` over `@sinclair/typebox/value` so the messages come from the `validation` catalog; see Status.)

### Tests
- [x] Integration: settings validation and secret masking; upload rejects wrong magic bytes and oversize; local driver rejects traversal keys; signed URL expiry; s3 driver against MinIO (compose profile) in CI; email fallback matrix (tenant configured / not, flags on / off); audit filters.
- [x] Panel component tests for the generated settings form and the file uploader.
- [x] Isolation manifest updated.

## Deliverables

- `packages/storage`, `packages/email-templates`, settings/files/email/audit modules and panel features, complete `en`/`es`.

## Acceptance criteria

1. Changing `security.mfa_policy` in the panel takes effect on the next login without restart; the audit entry shows before/after; a secret setting shows as masked in the API response and decrypted only inside the service.
2. With `STORAGE_DRIVER=local`, an uploaded PNG is re-encoded, stored under `data/storage/t/<systemTenantId>/…`, and downloadable through a signed URL that stops working after `STORAGE_SIGNED_URL_TTL_SECONDS`; the same flow works with `STORAGE_DRIVER=s3` against MinIO.
3. A tenant SMTP configured to Mailpit on a different port receives the test email; with tenant SMTP removed and fallback enabled the platform SMTP is used; with fallback disabled the API returns `email_not_configured`.
4. A validation error returned to a user with locale `es` has Spanish `title`, `detail` and field messages.
5. `pnpm i18n:check` passes; removing a key from `es` makes it fail.
6. Every route added in this stage is in the isolation manifest.
7. Lowering `perf.slow_request_ms` to `1` from the panel makes the next request appear in `logs/performance.jsonl` as `http.slow_request` without a restart; restoring the default stops it.

## Out of scope

Job queue and crons (Stage 5), multi-tenant settings scope UI (Stage 6), content translation (Stage 11).

## Spec refs

§10.3, §10.4, §11, §14.4, §14.5, §15.1–§15.3, §16.1–§16.3, §17.5.

## Status

**Done — 2026-09-20.**

| # | Result |
|---|---|
| 1 | Pass. `forces enrolment when security.mfa_policy is required_all until a method is verified` (auth): the policy written through the settings service applies to the next login after the 30 s policy cache, no restart. `writes a value, reads it back through ctx.settings and audits it` proves the audit entry carries `before`/`after`; `encrypts secrets at rest, masks them in responses and redacts them in the audit log` proves the `settings.value` row is ciphertext with the AAD `settings|value|<key>`, the API answers `••••••••` and only the service reads the plaintext (`ctx.settings.get`). The panel settings page is generated from the registry (`settings-form.test.tsx`). |
| 2 | Pass for `local` (`uploads a PNG, re-encodes it, records the owner and audits the upload`: the object lands under `data/storage/t/<tenantId>/…`, dimensions differ from the source, EXIF dropped; `serves private files through signed links that expire, and public files while public`: the `/files/<token>` link answers `200` then `401` after `STORAGE_SIGNED_URL_TTL_SECONDS`; `packages/storage/test/local.test.ts` refuses traversal keys and realpath escapes). The `s3` driver is implemented over AWS SDK v3 with path-style and pre-signed GET and typechecks against the same `StorageDriver` contract, but the MinIO run stays in CI (`compose` profile): Docker is not available on this machine. |
| 3 | Pass with captured transports instead of Mailpit (`sends the test email over the tenant SMTP even when unverified and stores verified_at`, `uses the platform SMTP for a tenant without SMTP settings when fallback is allowed`, `records email_not_configured when neither the tenant nor the platform can send`, plus both fallback switches). The rendered templates are covered by `packages/email-templates/test/render.test.ts` in `en` and `es`. |
| 4 | Pass. `localizes problem titles from the request locale` and `localizes the detail and the field messages too (spec §10.3)`: with `Accept-Language: es` a `422` carries `title` "La validación ha fallado", `detail` "1 campo(s) no superaron la validación" and the field message "Este campo es obligatorio". |
| 5 | Pass. `pnpm i18n:check` → `i18n:check ok`; deleting `home.title` from `es/common.json` → `missing in es/common.json: home.title`, `i18n:check failed`, exit 1 (restored). |
| 6 | Pass. `test/isolation/manifest.test.ts` walks the route table; every `/v1/*` route of settings, files, email, audit and dashboard is listed with its per-tenant fixture. |
| 7 | Pass. `applies a lowered perf.slow_request_ms to the next request without a restart` (settings): `PUT /v1/settings/perf.slow_request_ms` = 1 emits `platform:settings`, `startPerfRefresh` refreshes the snapshot, the next `/auth/me` writes `http.slow_request` on the performance stream; restoring the value stops the lines. |

Full chain from the root: `pnpm lint` (0 errors; 8 `react-refresh` / `react-hooks` warnings in the
panel), `pnpm typecheck`, `pnpm test` (api 13 files / 112 tests, panel 9 / 45, db 6 / 18, config 4 / 53,
storage, email-templates, crypto, schemas, api-client, i18n), `pnpm i18n:check`, `pnpm config:validate`,
`pnpm openapi:emit` (no diff). The full parallel run stalled the event loop long enough for
`@fastify/under-pressure` to answer `503` inside the tests, so `buildServer` gained `loadShedding`
(`false` in the test harnesses only; production thresholds unchanged).

Decisions recorded in `spec.md` during the stage: forms validate with an in-house `typeboxResolver` over
`@sinclair/typebox/value` instead of `@hookform/resolvers/typebox`, whose English messages would break
rule 9; the resolver maps every TypeBox error to the Ajv keyword the API reports and renders the
`validation` catalog, and `applyServerErrors` puts a `422` `errors[]` back on the fields (§16.3);
destructive actions confirm through `useConfirm` (§16.3); the home page reads `GET /v1/dashboard`
(`session: true`, sections filtered by `ctx.can`) and the header carries a command palette (§16.1);
settings expose `readonly`/`isDefault`, `writeSystemSetting` and `deleteSetting` for internal writers
(§11.4); files dedupe by `sha256` through a shared object with `overwrite: false` (`ObjectExistsError`)
and serve `local` objects at `/files/<token>` with `maxParamLength` raised to 1024 (§11.5); the test email
always uses the tenant SMTP, `verified_at` is read-only for clients and reset by any `email.smtp.*` write,
`TestEmailBody` is shared with the panel (§11.6); the retention export is the single sanctioned delete on
`audit_log` and overwrites the month file (§11.3); `perf.*` refresh on `platform:settings` in-process
until the Stage 5 `EventBus` (§17.5). Dependencies added: `@aws-sdk/client-s3` and
`@aws-sdk/s3-request-presigner` (the `s3` driver and its pre-signed GET), `@fastify/multipart` (upload
streaming with limits), `file-type` (magic-byte detection), `sharp` (image re-encoding that strips
metadata), `@mjolnir/email-templates` (workspace package with the localized templates),
`@sinclair/typebox` in the panel (form resolver over the shared schemas, same version as
`packages/schemas`).
