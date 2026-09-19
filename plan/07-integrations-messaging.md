# Stage 7 — Meta integrations: messaging

## Goal

Tenants connect WhatsApp Business numbers, Facebook Pages and Instagram accounts through the platform Meta app, receive messages via verified webhooks into a unified inbox, reply within provider rules, manage WhatsApp templates, and use a WhatsApp channel as MFA sender.

## Scope

`packages/integrations` core and Meta messaging connectors, OAuth and Embedded Signup, webhooks, inbox model and API, outbound sending, templates, token lifecycle, WhatsApp OTP for MFA, inbox UI. Publishing is Stage 8.

## Depends on

Stage 6.

## Tasks

### Package core (§13.2)
- [ ] `packages/integrations/src/core`: interfaces `OAuthConnector`, `MessagingConnector`, `PublishingConnector`, `WebhookVerifier`, `connectorRegistry`, typed errors (`ProviderError` with `retryable`), `MediaPolicy` skeleton.
- [ ] `MetaGraphClient` over `undici` through `safeFetch`: version pinning, `appsecret_proof`, usage-header backoff, retries on 429/5xx, structured logging without tokens; contract tests with `MockAgent` fixtures.

### Schema (§7.5, §7.6)
- [ ] Tenant tables: `channels`, `contacts`, `contact_identities`, `conversations`, `messages`, `message_attachments`, `wa_templates`.
- [ ] Platform tables: `channel_routes`, `webhook_events`.
- [ ] Migrations generated; `spec.md` §7.5/§7.6 checked.

### OAuth and Embedded Signup (§13.3)
- [ ] Signed `state` with nonce in `CacheStore`; routes `GET /v1/integrations/meta/authorize?type=…`, `GET /v1/integrations/meta/callback`; token exchange, long-lived tokens, asset listing, asset selection route creating `channels` (token encrypted, AAD per §13.3) and `channel_routes`; webhook subscription per asset.
- [ ] Deauthorize and data-deletion callbacks.
- [ ] Panel: channels page (connect WhatsApp / Facebook / Instagram, list with status, disconnect, set `mfa_sender`), all behind `channels.manage` and `META_ENABLED` from `/public/config`.

### Webhooks (§13.4)
- [ ] `GET/POST /webhooks/meta` with raw body, signature verification, `channel_routes` lookup, `webhook_events` dedupe, enqueue to `webhooks` queue, fast 200.
- [ ] `webhooks.meta` job: normalization for WhatsApp, Messenger and Instagram (text, media, location, reactions, statuses, template status updates, unsupported), contact/identity upsert, conversation window update, media download to storage through `ctx.storage`, `inbox.message` event.
- [ ] Suspended tenants: acknowledged and dropped with a counter.

### Inbox (§13.5)
- [ ] Routes under `/v1/inbox`: conversations list (filters: channel, status, assignee, unread; cursor), conversation detail with messages, assign, open/close, mark read, contact merge (`inbox.write`, audited), contact edit.
- [ ] Search over message bodies (`LIKE` on normalized text; translation-aware search arrives in Stage 11).
- [ ] Panel inbox: three-pane layout, live updates via SSE, composer with window state (open / template required / closed), attachments, template picker with parameter form, assignment, contact side panel.

### Outbound (§13.6)
- [ ] `POST /v1/inbox/conversations/:id/messages` → `messages` row `queued` → `messaging.send` job → connector → `external_id`; status updates from webhooks; 4xx final with localized provider error mapping; 429/5xx retries.
- [ ] Per-tenant outbound rate limits (settings with defaults) enforced with `RateLimitStore`; `Idempotency-Key` support.
- [ ] WhatsApp templates: sync route, `wa_templates` upsert, status updates from webhooks, parameter validation before sending.

### MFA sender (§9.4, §13.6)
- [ ] `MfaSender` implementation using a channel with `mfa_sender = true` and the authentication template; fallback to the system tenant's sender under `security.mfa_whatsapp_fallback_to_platform`; dedicated rate limit; enrolment by verification code; WhatsApp method now visible in the panel when a sender exists.

### Token lifecycle (§13.9)
- [ ] Cron `channels.token_check` declared with `defineCron({ scope: 'tenant', schedule: daily, configurable: true, tenantAdjustable: false })` (§12.6) with `debug_token`, `needs_reauth` transition, event, one-time email to tenant admins (template from Stage 4 placeholder completed), sending paused on the channel; reconnect flow restores.
- [ ] Task type `inbox.export` declared with `defineTask({ permission: 'inbox.read', schedulable: true, sideEffects: 'read' })`: conversations and messages of a date range and optional channel as CSV through `storeResult` (§12.6).

### Docs
- [ ] `docs/runbooks/meta-app.md` with permissions, App Review checklist, webhook URLs, privacy and data-deletion URLs, test users.

### Tests
- [ ] Contract tests per connector with recorded fixtures (inbound payloads of every message type, statuses, errors 4xx/5xx/429).
- [ ] Integration: signature rejection, dedupe, unknown route drop, window enforcement, template parameter validation, rate limit, MFA via WhatsApp with fallback matrix, token check transitions.
- [ ] Isolation manifest updated for every `/v1/inbox/*`, `/v1/channels/*`, `/v1/integrations/*` route; webhook routing test proving an entry for tenant A never touches tenant B.

## Deliverables

- `packages/integrations` (core + Meta messaging), inbox module and UI, channels UI, WhatsApp MFA sender, runbook.

## Acceptance criteria

1. With `META_ENABLED=true` and a Meta test app, a tenant admin connects a WhatsApp test number through Embedded Signup; the channel appears `active` and `channel_routes` maps the phone number id to the tenant.
2. A message sent to the test number appears in the inbox within seconds via SSE; replying inside the window is delivered and its status moves to `delivered`/`read`.
3. After 24 h without inbound (simulated), the composer requires a template; sending a synced template with parameters succeeds; a wrong parameter count is rejected before enqueueing.
4. A forged webhook (bad signature) is rejected with 401 and logged; a replayed webhook is acknowledged and not processed twice.
5. Enabling `mfa_sender` on the channel lets a user enrol WhatsApp OTP and log in with it; a tenant without a sender uses the platform sender when the fallback is enabled and sees no WhatsApp option otherwise.
6. Contract tests run offline in CI without Meta credentials.
7. Isolation suite green with the new routes.

## Out of scope

Publishing (Stage 8), BYO Meta app, message templates editor (only sync), chatbots.

## Spec refs

§7.5, §7.6, §9.4, §12.4, §12.5, §12.6, §13.1–§13.6, §13.9, §13.10, §14.5, §16.2.
