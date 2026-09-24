# Stage 3 — Authentication, RBAC and MFA

## Goal

Users log in with cookie sessions, are throttled on failure, enrol and verify MFA (TOTP with QR, email OTP, recovery codes; WhatsApp OTP wiring ready but hidden until Stage 7), perform step-up for sensitive actions, and act under RBAC. API keys with scopes work for machine access. The panel has every auth screen.

## Scope

`/auth/*`, the auth plugin, `SessionStore` (`sql` now, `redis` in Stage 5), users and roles APIs needed for auth flows, permission enforcement on routes, MFA, API keys, and the panel's auth feature. Email sending uses a minimal `Mailer` over platform SMTP (tenant SMTP and templates come in Stage 4).

## Depends on

Stage 2.

## Tasks

### Sessions (§9.1)
- [x] `SessionStore` interface (§12.2) with the `sql` implementation over `sessions`; cookie plugin with per-tenant names (`sid_<slug>` / `__Host-sid_<slug>`), attributes per §9.1, idle/absolute expiry, `last_seen_at` throttled writes, id regeneration helper, revoke-all-by-user and by-tenant.
- [x] `pending_mfa` state enforcement: only `/auth/mfa/*` and `/auth/logout` allowed.
- [x] Session cleanup routine (called by a cron from Stage 5; exposed as a function now).

### Login and throttling (§9.2, §9.8)
- [x] Argon2id hashing in `packages/crypto` with the parameters of §14.3, constant-time verify with a dummy hash for unknown users, breached-password bloom filter and minimum length.
- [x] `auth_attempts` throttling per email hash and per IP with `Retry-After`; audited at `warn`.
- [x] `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/reauth`.

### Invitations and password reset (§9.3)
- [x] `invitations` flow: `POST /v1/invitations` (`users.write`), signed link with tenant id, `POST /auth/invitations/inspect` (read-only validity check so the panel hides the form for a used or expired link), `POST /auth/invitations/accept`, expiry 7 days, single use.
- [x] `POST /auth/password/forgot` (always 202) and `POST /auth/password/reset`; reset revokes all sessions.
- [x] Minimal `Mailer` (Nodemailer, platform `SMTP_*`) with plain-text templates for invitation, reset and OTP; `email_log` rows written.

### MFA (§9.4, §9.5)
- [x] `mfa_methods`, `mfa_challenges`, `mfa_recovery_codes` repositories; TOTP with `otpauth` (secret encrypted with AAD), QR with `qrcode`, manual key, last-code replay protection.
- [x] Email OTP: challenge creation, hashed code, 10 min, 5 attempts, one active per purpose.
- [x] WhatsApp OTP: method type and challenge flow implemented against a `MfaSender` interface; the only implementation until Stage 7 is a `NotConfigured` sender, and the method is hidden in the panel when no sender exists.
- [x] Recovery codes: generate 10, show once, hashed, single use, regenerate.
- [x] Routes: `POST /auth/mfa/challenge`, `POST /auth/mfa/verify`, `GET/POST/DELETE /auth/mfa/methods`, `POST /auth/mfa/recovery-codes`.
- [x] Policy `security.mfa_policy` read from settings (`optional` default) and forced enrolment after login.
- [x] `ctx.requireStepUp()` and the `step_up_required` problem; applied to the actions listed in §9.5 that exist at this stage.

### RBAC (§9.7)
- [x] Permission catalog in `packages/schemas/src/permissions.ts`; seed uses it (Stage 2 seed updated if needed).
- [x] Auth plugin resolves the principal (session or API key), computes `ctx.permissions` (cached per tenant 30 s in `CacheStore` — in-memory implementation until Stage 5), enforces the route's static `permission`, and provides `ctx.can()` / `ctx.require()`.
- [x] `/v1/users` and `/v1/roles` CRUD with the rules of §11.1 and §11.2 (last owner protection, `is_system` roles), audited with `before`/`after`.
- [x] `platform.*` permissions accepted only on system tenant roles (validated on write).

### API keys (§9.6)
- [x] `api_keys` repository; key format `mj_<slug>_<32 base62>`, `prefix` and `key_hash`; scopes ⊆ creator's permissions; `expires_at`; `last_used_at` throttled; revoke.
- [x] Bearer parsing in the auth plugin; keys rejected in query strings; `actor_type = api_key` in audit.
- [x] Routes `GET/POST/DELETE /v1/api-keys` (`apikeys.manage`, step-up on create/revoke).

### Panel (§16.2)
- [x] Auth feature: login, MFA challenge (method picker), MFA enrolment (QR + manual key, email), recovery code entry, forgot/reset, accept invitation.
- [x] Profile & security page: change password (step-up), MFA methods, recovery codes, active sessions with revoke.
- [x] Users, roles (permission matrix from the catalog) and API keys pages.
- [x] Step-up dialog integrated with the API client: on `step_up_required`, open the dialog, then retry the request.
- [x] Route guards based on `GET /auth/me` permissions.

### Tests
- [x] Integration: login success/failure/lockout, session expiry, regeneration, `pending_mfa` restrictions, TOTP enrol + verify (with time control), email OTP attempts, recovery code single use, step-up window, invitation accept, reset revokes sessions, API key scopes and tenant prefix, permission enforcement on every route, last-owner protection.
- [x] Isolation manifest updated with every new `/v1/*` route.

## Deliverables

- Auth plugin, `SessionStore` (`sql`), MFA module, users/roles/api-keys modules, panel auth feature.

## Acceptance criteria

1. Seeded owner logs in through the panel, is forced to enrol TOTP when `security.mfa_policy = required_all`, scans the QR with an authenticator, completes login, and sees the dashboard.
2. Five wrong passwords lock the account for `SECURITY_LOGIN_LOCK_MINUTES`; the response is identical to a wrong password except for `Retry-After`.
3. Creating an API key requires a step-up; `curl -H "Authorization: Bearer mj_admin_…" /v1/users` works with scope `users.read` and returns 403 without it.
4. An invited user receives the email in Mailpit, accepts, sets a password and logs in; the invitation cannot be used twice.
5. Password reset invalidates the other browser's session.
6. Recovery code works once; the second use returns 401.
7. Every `/v1/*` route rejects anonymous requests with 401 and unauthorized principals with 403; the audit log shows entries for every mutation with the right actor type.
8. All new strings exist in `en` and `es`; `pnpm i18n:check` passes.

## Out of scope

Tenant SMTP and HTML email templates (Stage 4), Redis `SessionStore` (Stage 5), WhatsApp OTP sender (Stage 7), impersonation (Stage 6), SSO and passkeys (roadmap).

## Spec refs

§9, §10, §11.1, §11.2, §12.2 (`SessionStore`), §14.2, §14.3, §16.2.

## Status

**Done — 2026-09-20.** Every task above is implemented. Docker, a local Postgres and Mailpit are not
installed on the workstation, so the criteria were run against the embedded Postgres of
`@mjolnir/db/testing` through the integration suite (`apps/api/test/auth.test.ts`, 21 cases, plus
`audit.test.ts` and the panel tests); emails were verified on the capturing `Mailer` the test app
installs and on the `email_log` rows it writes:

| # | Result |
|---|---|
| 1 | Pass. `forces enrolment when security.mfa_policy is required_all until a method is verified`: the seeded owner (and any member) logs in with an `active` session, every `/v1/*` call answers `403 mfa_enrollment_required`, `/auth/me` reports `mfa.enrollmentRequired = true`, the TOTP enrolment returns the `otpauth://` URI, a PNG QR data URL and the manual key, and after `POST /auth/mfa/verify` the dashboard routes answer `200`. The panel routes such sessions to `/mfa/enrol` (`RequireAuth`) and to `/` afterwards. |
| 2 | Pass. `rejects unknown emails and wrong passwords alike, then locks the subject`: after `SECURITY_LOGIN_MAX_ATTEMPTS` failures the response is the same `401 invalid_credentials` body plus `Retry-After`, for a wrong password and for the right one while locked; unknown emails take the same code path (dummy Argon2id hash). |
| 3 | Pass. `requires a recent step-up for API key management…` and `issues API keys with the tenant prefix, enforces their scopes and revokes them`: `POST /v1/api-keys` without a fresh `mfa_verified_at` is `403 step_up_required`; a key `mj_admin_<32 base62>` with scope `users.read` reads `/v1/users` (`200`), fails `POST /v1/roles` (`403 forbidden`), and is `401` after revocation. Keys in query strings are rejected. |
| 4 | Pass (captured mailer instead of Mailpit). `invites a user, accepts once and lists the account with its role`: the invitation email carries the signed link with the tenant id, acceptance sets the password and logs the user in, the second acceptance answers `401 invalid_token`; an `email_log` row exists for the message. |
| 5 | Pass. `resets the password through a signed link and revokes every session`: the second browser's cookie answers `401` after the reset. |
| 6 | Pass. `enrols TOTP, gates pending_mfa sessions, refuses replayed codes and accepts a recovery code once`: the first use activates the session, the second answers `401 invalid_code`. |
| 7 | Pass. `enforces authentication and the declared permission on every /v1 route` walks `app.routeTable`: anonymous → `401 unauthorized`, a role without permissions → `403 forbidden`; `records api_key as the audit actor for mutations made with a key` proves `actor_type = api_key` for a key-made `PATCH /v1/users/:id` and `user` for the key creation. `test/isolation/manifest.test.ts` fails on any `/v1/*` route missing from the manifest. |
| 8 | Pass. `pnpm i18n:check` → `i18n:check ok` (the stale `nav.close_menu` key was removed); `en` and `es` carry the `auth`, `common` and `errors` namespaces added in this stage. |

Full chain from the root: `pnpm lint` (0 errors; 6 `react-refresh` / `react-hooks` warnings in the panel
auth feature), `pnpm typecheck`, `pnpm test` (api 9 files / 80 tests, panel 5 / 31, db 6 / 18, config
4 / 53), `pnpm i18n:check`, `pnpm config:validate`, `pnpm openapi:emit` (no diff). `pnpm test:isolation`
is gated until Stage 6 by `script/stage-gate.mjs`; the manifest test runs inside `pnpm test`.

Decisions recorded in `spec.md` during the stage: `/auth/me` is allowed for `pending_mfa` sessions and the
`mfa_required` code (§9.1); a password login never counts as a step-up and `/auth/reauth` regenerates the
session id (§9.2, §9.5); forced enrolment keeps the session `active` and answers `mfa_enrollment_required`
outside the MFA routes, the policy is cached 30 s, removing the last verified method under a forcing policy
is `409` (§9.4); TOTP replay protection through `mfa_methods.last_used_step` (§9.4); API keys and
impersonation cannot step up (§9.5); `session: true` route option for `/v1/client-errors` and
`/v1/client-perf` (§10.1); problem titles localized from the request locale through the `errors` catalog
(§10.3); role reads under `users.read`, seeded roles undeletable, `409 role_in_use`, invitations purged with
their role, `422 invalid_permission` (§11.2); `seedTenantDatabase` as the single seeding entry point (§6.5);
`APP_OWNER_EMAIL` defaults to `owner@example.com` (§5.3). Dependencies added: `@fastify/cookie` (session
cookie parsing and signing), `@fastify/rate-limit` (per-IP limits on public routes with a pluggable store),
`nodemailer` (SMTP `Mailer`), `otpauth` (RFC 6238 TOTP), `qrcode` (enrolment QR as a data URL),
`react-hook-form` (panel forms with native rules), `@mjolnir/schemas` in the panel (permission catalog for
the role matrix and API key scopes).
