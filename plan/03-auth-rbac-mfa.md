# Stage 3 — Authentication, RBAC and MFA

## Goal

Users log in with cookie sessions, are throttled on failure, enrol and verify MFA (TOTP with QR, email OTP, recovery codes; WhatsApp OTP wiring ready but hidden until Stage 7), perform step-up for sensitive actions, and act under RBAC. API keys with scopes work for machine access. The panel has every auth screen.

## Scope

`/auth/*`, the auth plugin, `SessionStore` (`sql` now, `redis` in Stage 5), users and roles APIs needed for auth flows, permission enforcement on routes, MFA, API keys, and the panel's auth feature. Email sending uses a minimal `Mailer` over platform SMTP (tenant SMTP and templates come in Stage 4).

## Depends on

Stage 2.

## Tasks

### Sessions (§9.1)
- [ ] `SessionStore` interface (§12.2) with the `sql` implementation over `sessions`; cookie plugin with per-tenant names (`sid_<slug>` / `__Host-sid_<slug>`), attributes per §9.1, idle/absolute expiry, `last_seen_at` throttled writes, id regeneration helper, revoke-all-by-user and by-tenant.
- [ ] `pending_mfa` state enforcement: only `/auth/mfa/*` and `/auth/logout` allowed.
- [ ] Session cleanup routine (called by a cron from Stage 5; exposed as a function now).

### Login and throttling (§9.2, §9.8)
- [ ] Argon2id hashing in `packages/crypto` with the parameters of §14.3, constant-time verify with a dummy hash for unknown users, breached-password bloom filter and minimum length.
- [ ] `auth_attempts` throttling per email hash and per IP with `Retry-After`; audited at `warn`.
- [ ] `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/reauth`.

### Invitations and password reset (§9.3)
- [ ] `invitations` flow: `POST /v1/invitations` (`users.write`), signed link with tenant id, `POST /auth/invitations/accept`, expiry 7 days, single use.
- [ ] `POST /auth/password/forgot` (always 202) and `POST /auth/password/reset`; reset revokes all sessions.
- [ ] Minimal `Mailer` (Nodemailer, platform `SMTP_*`) with plain-text templates for invitation, reset and OTP; `email_log` rows written.

### MFA (§9.4, §9.5)
- [ ] `mfa_methods`, `mfa_challenges`, `mfa_recovery_codes` repositories; TOTP with `otpauth` (secret encrypted with AAD), QR with `qrcode`, manual key, last-code replay protection.
- [ ] Email OTP: challenge creation, hashed code, 10 min, 5 attempts, one active per purpose.
- [ ] WhatsApp OTP: method type and challenge flow implemented against a `MfaSender` interface; the only implementation until Stage 7 is a `NotConfigured` sender, and the method is hidden in the panel when no sender exists.
- [ ] Recovery codes: generate 10, show once, hashed, single use, regenerate.
- [ ] Routes: `POST /auth/mfa/challenge`, `POST /auth/mfa/verify`, `GET/POST/DELETE /auth/mfa/methods`, `POST /auth/mfa/recovery-codes`.
- [ ] Policy `security.mfa_policy` read from settings (`optional` default) and forced enrolment after login.
- [ ] `ctx.requireStepUp()` and the `step_up_required` problem; applied to the actions listed in §9.5 that exist at this stage.

### RBAC (§9.7)
- [ ] Permission catalog in `packages/schemas/src/permissions.ts`; seed uses it (Stage 2 seed updated if needed).
- [ ] Auth plugin resolves the principal (session or API key), computes `ctx.permissions` (cached per tenant 30 s in `CacheStore` — in-memory implementation until Stage 5), enforces the route's static `permission`, and provides `ctx.can()` / `ctx.require()`.
- [ ] `/v1/users` and `/v1/roles` CRUD with the rules of §11.1 and §11.2 (last owner protection, `is_system` roles), audited with `before`/`after`.
- [ ] `platform.*` permissions accepted only on system tenant roles (validated on write).

### API keys (§9.6)
- [ ] `api_keys` repository; key format `mj_<slug>_<32 base62>`, `prefix` and `key_hash`; scopes ⊆ creator's permissions; `expires_at`; `last_used_at` throttled; revoke.
- [ ] Bearer parsing in the auth plugin; keys rejected in query strings; `actor_type = api_key` in audit.
- [ ] Routes `GET/POST/DELETE /v1/api-keys` (`apikeys.manage`, step-up on create/revoke).

### Panel (§16.2)
- [ ] Auth feature: login, MFA challenge (method picker), MFA enrolment (QR + manual key, email), recovery code entry, forgot/reset, accept invitation.
- [ ] Profile & security page: change password (step-up), MFA methods, recovery codes, active sessions with revoke.
- [ ] Users, roles (permission matrix from the catalog) and API keys pages.
- [ ] Step-up dialog integrated with the API client: on `step_up_required`, open the dialog, then retry the request.
- [ ] Route guards based on `GET /auth/me` permissions.

### Tests
- [ ] Integration: login success/failure/lockout, session expiry, regeneration, `pending_mfa` restrictions, TOTP enrol + verify (with time control), email OTP attempts, recovery code single use, step-up window, invitation accept, reset revokes sessions, API key scopes and tenant prefix, permission enforcement on every route, last-owner protection.
- [ ] Isolation manifest updated with every new `/v1/*` route.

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
