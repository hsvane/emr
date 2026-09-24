# Stage 13 — Settings first: platform configuration out of `mjolnir.config`

## Goal

`mjolnir.config` (and so every generated `.env`) keeps only what must be known before the database is reachable: DSNs, tenancy topology and public URLs, root secrets, network and SSRF guards, logger bootstrap, locales bundled into the panel, dev services. Everything else — app name, session and login policies, impersonation limits, reserved slugs, storage, platform SMTP, the Meta app, translation and AI providers, panel error reports — is a platform setting edited in the panel, encrypted when secret, applied without a restart (except the storage connection). Existing installs keep their values: `reconfigure.sh` imports them once.

## Scope

`packages/schemas` (`RUNTIME_SETTINGS`), `packages/config` (`RuntimeKeysSchema`, validation, generators), `packages/db` (seed, `settings:import-legacy`), `apps/api` (live snapshot, consumers that cached values at boot), `apps/adminpanel` (settings tabs, labels, `/public/config` instead of `VITE_*`), `script/reconfigure.sh`, `mjolnir.config.example`, spec §5, §6, §9, §11, §13, §14, §16, docs.

## Depends on

Stages 1–12.

## Tasks

### Rule (§5.1, CLAUDE.md)
- [x] CLAUDE.md rule 1 rewritten as "settings first, `.env` last": new options are settings unless essential in the file; a request to force one into the file is questioned; any key change updates `reconfigure.sh` in the same change.

### Registry and configuration (§5.3, §11.4)
- [x] `RUNTIME_SETTINGS` in `packages/schemas/src/settings.ts`: 52 platform settings (`platform.*`), each naming its old key; secrets encrypted; storage connection keys `restartRequired`.
- [x] `packages/config`: moved keys out of `ConfigSchema` into `RuntimeKeysSchema` (type and default only); `MjolnirConfig` = static + runtime keys; `validateConfig` warns about moved keys and fills their defaults; cross-field rules of moved keys removed; `APP_TIMEZONE` removed (unused).
- [x] `mjolnir.config.example` and spec §5.3 without the moved keys; §5.3 "Moved to platform settings" table; spec-sync test checks it against `RuntimeKeysSchema`, and the registry defaults against the old defaults.
- [x] Panel `.env` no longer carries `VITE_APP_NAME`, `VITE_MAX_UPLOAD_MB`, `VITE_CLIENT_ERRORS_ENABLED`; `/public/config` adds `files.maxUploadMb`; the panel applies `clientErrors.enabled` from it.

### Runtime (§5.3, §11.4)
- [x] `apps/api/src/lib/platform-config.ts`: `config.<OLD_KEY>` getters over a snapshot of the system database (stored row > value the config was built with > default); loaded before the server and the worker build anything, refreshed every 60 s and on `platform:settings`, and synchronously after `PUT /v1/settings` in the saving process.
- [x] Consumers that cached values at boot read them per use: platform mailer (rebuilt when the SMTP options change), session idle timeout, upload ceiling (per request), WhatsApp MFA Graph client, Meta routes (always mounted, 404 while not configured, credentials through getters), AI module (always mounted, 404 while `platform.ai.enabled` is off).
- [x] Seed never writes rows for `RUNTIME_SETTINGS` (no row = default).
- [x] Step-up for `platform.smtp.*`, `platform.storage.*` and every platform secret (API and panel).

### Migration of existing installs (§5.7)
- [x] `pnpm settings:import-legacy [--file]` (`packages/db`): imports moved keys of an old file, skipping defaults and invalid values, never overwriting a panel value, encrypting secrets like the API (AAD `settings.value.<key>`).
- [x] `reconfigure.sh`: no prompts for moved keys; `MOVED_KEYS` (test-bound to `RUNTIME_KEYS`); old values plus dev-service defaults (Mailpit port, MinIO, LibreTranslate) set aside in `.run/legacy-settings.config` (0600) and imported in the new step 12; the webhook verify token is no longer generated.

### Panel (§16.5)
- [x] `platform_*` groups placed in the settings tabs next to their tenant counterparts; labels and help in `en`/`es` for every key; enum labels for the storage driver; a test asserts every registry key has labels in both catalogs and every group a tab.

### Docs
- [x] Spec §5.1, §5.4, §5.5, §5.7, §6, §9, §11, §13, §14, §15, §16; `docs/ai.md`, `docs/perf.md`, `docs/translation.md`, `docs/security-review.md`, runbooks.

## Acceptance

1. `pnpm config:validate` on an old `mjolnir.config` with moved keys: no problems, one warning per moved key.
2. `pnpm test` green in `packages/config`, `packages/schemas`, `apps/adminpanel`, `apps/api` (`settings.test.ts` covers the live getters, step-up and the legacy import).
3. `./script/reconfigure.sh` on a checkout with an old `mjolnir.config`: the moved keys disappear from the file, step 12 lists them as imported, and *Settings* of the system tenant shows the values (secrets as "a value is stored").
4. Changing `platform.smtp.from_name` or `platform.ai.enabled` in the panel takes effect on the next request, without restarting the API or the worker.
