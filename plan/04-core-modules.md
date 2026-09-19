# Stage 4 — Core modules

## Goal

The starter's day-one modules are complete: a settings registry with generated UI, files and media with `local` and `s3` drivers, email with tenant SMTP and platform fallback and localized templates, audit log UI, and complete `en`/`es` catalogs including localized API errors.

## Scope

Settings, files, email, audit UI, i18n completion. Users and roles UI were delivered in Stage 3 and are polished here.

## Depends on

Stage 3.

## Tasks

### Settings registry (§11.4)
- [ ] `defineSetting()` in `packages/schemas/src/settings.ts` with the day-one keys of §11.4, scopes `platform`/`tenant`, schemas, defaults, `secret`, `permission`, `group`, `restartRequired`. Includes the `performance` group of scope `platform` (§17.5): `perf.slow_query_ms` (500), `perf.slow_request_ms` (2000), `perf.slow_job_ms` (60000), `perf.slow_page_ms` (3000), `perf.slow_outbound_ms` (5000), `perf.ai_slow_ms` (20000), `perf.ai_max_tokens` (8000), all with `PERF_DEFAULTS` from `apps/api/src/lib/perf.ts` as defaults. (`jobs.*` settings are declared by Stage 5 and `ai.*` by Stage 12.)
- [ ] Settings service: `ctx.settings.get(key)` with cache, validated writes, encryption of `secret` values through `packages/crypto` (AAD `settings|value|<key>`), masked reads, audit with redaction.
- [ ] Routes `GET /v1/settings`, `PUT /v1/settings/:key` (`settings.read`/`settings.write`), and platform scope under `/platform/settings` (registered now, mounted only in `multi` from Stage 6). In the system tenant, `platform` settings are also administered through `/v1/settings` with `platform.settings.*` permissions so `single` mode has a UI for them.
- [ ] `perf.thresholds()` fed by the settings service: process-level snapshot refreshed within 60 s and invalidated on `platform:settings` (in-process until the `EventBus` exists in Stage 5); `GET /public/config` exposes `perf.slowPageMs` from `perf.slow_page_ms`.
- [ ] Panel: settings pages generated from the registry (groups, labels and help from i18n `settings` namespace), secret fields masked with "replace" action, step-up for the keys listed in §9.5.

### Files & media (§11.5)
- [ ] `packages/storage`: `StorageDriver` interface, `local` driver (tenant root, realpath check, streaming), `s3` driver (AWS SDK v3, endpoint/path-style options, pre-signed GET), driver factory from `STORAGE_*`.
- [ ] Upload route with `@fastify/multipart`, limits from settings bounded by `STORAGE_MAX_UPLOAD_MB`, magic-byte validation (`file-type`), MIME allowlist, image re-encoding with `sharp`, `sha256` dedupe, `files` rows.
- [ ] Serving: `/files/<token>` for the `local` driver with signed tokens (`SECURITY_STATE_SECRET`, expiry `STORAGE_SIGNED_URL_TTL_SECONDS`), `Content-Disposition` rules (SVG/HTML/PDF as attachment), `public` visibility handling; `s3` returns pre-signed URLs.
- [ ] `ctx.storage` wrapper applying the `t/<tenantId>/` prefix; soft delete with purge function (cron in Stage 5).
- [ ] Routes `GET/POST/DELETE /v1/files`, `GET /v1/files/:id/url`; panel file manager (upload with progress, list, preview, copy URL, delete).

### Email (§11.6)
- [ ] `packages/email-templates`: localized templates (invitation, password reset, OTP, test email, tenant owner invitation, channel needs re-auth placeholder) with HTML + text output; branding from settings.
- [ ] `Mailer` selection per §11.6: tenant SMTP from `email.smtp.*` settings, platform SMTP from `SMTP_*`, fallback rule with both flags, `email_not_configured` error.
- [ ] "Send test email" route (`email.manage`, step-up) storing `email.smtp.verified_at`.
- [ ] `email_log` listing route and panel page (`email.manage`); sends remain synchronous with retries until the queue exists (Stage 5 moves them to the `email` queue).

### Audit UI (§11.3)
- [ ] `GET /v1/audit` filters (actor, action, entity, date range) with cursor pagination; panel page with filters and a before/after diff viewer.
- [ ] Retention export function (becomes the tenant cron `audit.retention` in Stage 5) writing JSON lines to storage under `audit/<yyyy-mm>.jsonl`; the on-demand export of a date range becomes the task type `audit.export` in Stage 5.

### i18n (§15.1–§15.3)
- [ ] Locale resolution chain in `ctx.locale` (user → tenant default → `Accept-Language` → app default); user locale/timezone editable in profile.
- [ ] `packages/i18n` complete namespaces (`common`, `errors`, `validation`, `enums`, `settings`, `emails`); Problem Details localized (`title`, `detail`, Ajv keyword → validation message map).
- [ ] `pnpm i18n:check`: missing keys in `es`, unused keys, keys used in code but absent in `en`.
- [ ] Panel: lazy-loaded locale bundles, `Intl` formatting helpers using user timezone, locale switcher persists to profile when logged in.

### Panel polish
- [ ] Dashboard with counts (users, files, recent audit), command palette, consistent empty/error/loading states, confirmation dialogs.
- [ ] Forms use `@hookform/resolvers/typebox` with shared schemas; server `errors[]` mapped to fields.

### Tests
- [ ] Integration: settings validation and secret masking; upload rejects wrong magic bytes and oversize; local driver rejects traversal keys; signed URL expiry; s3 driver against MinIO (compose profile) in CI; email fallback matrix (tenant configured / not, flags on / off); audit filters.
- [ ] Panel component tests for the generated settings form and the file uploader.
- [ ] Isolation manifest updated.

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
