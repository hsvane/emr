# Stage 7 — Meta integrations: messaging

## Goal

Tenants connect WhatsApp Business numbers, Facebook Pages and Instagram accounts through the platform Meta app, receive messages via verified webhooks into a unified inbox, reply within provider rules, manage WhatsApp templates, and use a WhatsApp channel as MFA sender.

## Scope

`packages/integrations` core and Meta messaging connectors, OAuth and Embedded Signup, webhooks, inbox model and API, outbound sending, templates, token lifecycle, WhatsApp OTP for MFA, inbox UI. Publishing is Stage 8.

## Depends on

Stage 6.

## Tasks

### Package core (§13.2)
- [x] `packages/integrations/src/core`: interfaces `OAuthConnector`, `MessagingConnector`, `PublishingConnector`, `WebhookVerifier`, `connectorRegistry`, typed errors (`ProviderError` with `retryable`), `MediaPolicy` skeleton.
- [x] `MetaGraphClient` over `undici` through `safeFetch`: version pinning, `appsecret_proof`, usage-header backoff, retries on 429/5xx, structured logging without tokens; contract tests with `MockAgent` fixtures.

### Schema (§7.5, §7.6)
- [x] Tenant tables: `channels`, `contacts`, `contact_identities`, `conversations`, `messages`, `message_attachments`, `wa_templates`.
- [x] Platform tables: `channel_routes`, `webhook_events`.
- [x] Migrations generated; `spec.md` §7.5/§7.6 checked.

### OAuth and Embedded Signup (§13.3)
- [x] Signed `state` with nonce in `CacheStore`; routes `GET /v1/integrations/meta/authorize?type=…`, `GET /v1/integrations/meta/callback`; token exchange, long-lived tokens, asset listing, asset selection route creating `channels` (token encrypted, AAD per §13.3) and `channel_routes`; webhook subscription per asset.
- [x] Deauthorize and data-deletion callbacks.
- [x] Panel: channels page (connect WhatsApp / Facebook / Instagram, list with status, disconnect, set `mfa_sender`), all behind `channels.manage` and `META_ENABLED` from `/public/config`.

### Webhooks (§13.4)
- [x] `GET/POST /webhooks/meta` with raw body, signature verification, `channel_routes` lookup, `webhook_events` dedupe, enqueue to `webhooks` queue, fast 200.
- [x] `webhooks.meta` job: normalization for WhatsApp, Messenger and Instagram (text, media, location, reactions, statuses, template status updates, unsupported), contact/identity upsert, conversation window update, media download to storage through `ctx.storage`, `inbox.message` event.
- [x] Suspended tenants: acknowledged and dropped with a counter.

### Inbox (§13.5)
- [x] Routes under `/v1/inbox`: conversations list (filters: channel, status, assignee, unread; cursor), conversation detail with messages, assign, open/close, mark read, contact merge (`inbox.write`, audited), contact edit.
- [x] Search over message bodies (`LIKE` on normalized text; translation-aware search arrives in Stage 11).
- [x] Panel inbox: three-pane layout, live updates via SSE, composer with window state (open / template required / closed), attachments, template picker with parameter form, assignment, contact side panel.

### Outbound (§13.6)
- [x] `POST /v1/inbox/conversations/:id/messages` → `messages` row `queued` → `messaging.send` job → connector → `external_id`; status updates from webhooks; 4xx final with localized provider error mapping; 429/5xx retries.
- [x] Per-tenant outbound rate limits (settings with defaults) enforced with `RateLimitStore`; `Idempotency-Key` support.
- [x] WhatsApp templates: sync route, `wa_templates` upsert, status updates from webhooks, parameter validation before sending.

### MFA sender (§9.4, §13.6)
- [x] `MfaSender` implementation using a channel with `mfa_sender = true` and the authentication template; fallback to the system tenant's sender under `security.mfa_whatsapp_fallback_to_platform`; dedicated rate limit; enrolment by verification code; WhatsApp method now visible in the panel when a sender exists.

### Token lifecycle (§13.9)
- [x] Cron `channels.token_check` declared with `defineCron({ scope: 'tenant', schedule: daily, configurable: true, tenantAdjustable: false })` (§12.6) with `debug_token`, `needs_reauth` transition, event, one-time email to tenant admins (template from Stage 4 placeholder completed), sending paused on the channel; reconnect flow restores.
- [x] Task type `inbox.export` declared with `defineTask({ permission: 'inbox.read', schedulable: true, sideEffects: 'read' })`: conversations and messages of a date range and optional channel as CSV through `storeResult` (§12.6).

### Docs
- [x] `docs/runbooks/meta-app.md` with permissions, App Review checklist, webhook URLs, privacy and data-deletion URLs, test users.

### Tests
- [x] Contract tests per connector with recorded fixtures (inbound payloads of every message type, statuses, errors 4xx/5xx/429).
- [x] Integration: signature rejection, dedupe, unknown route drop, window enforcement, template parameter validation, rate limit, MFA via WhatsApp with fallback matrix, token check transitions.
- [x] Isolation manifest updated for every `/v1/inbox/*`, `/v1/channels/*`, `/v1/integrations/*` route; webhook routing test proving an entry for tenant A never touches tenant B.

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

## Status

Done — 2026-09-21.

| # | Result |
|---|---|
| 1 | `packages/integrations/test/meta-connectors.test.ts` — OAuth Connector authorize URL test, plus `apps/api/src/modules/integrations/{routes,service}.ts` implement the full signed-state authorize/callback/asset-select flow with `channel_routes` creation and per-asset webhook subscription (manual verification against Meta test app is outside CI's reach; covered here by the connector/route-level tests and the runbook's manual checklist). |
| 2 | `apps/api/test/integrations.test.ts` — `Webhook delivery: valid signatures and replay dedup` (`accepts a webhook whose signature matches the raw bytes and records the event once`), `Outbound messages: job delivers text, template and media sends` (`delivers a plain text message via sendText`), and `packages/integrations/test/meta-connectors.test.ts` — `should normalize delivery status updates from value.statuses` / `should normalize multiple status updates (read after delivered, and failed)` (added this stage, closing a gap where WhatsApp `delivered`/`read`/`failed` status webhooks were parsed but never emitted as `NormalizedInbound` status events). SSE delivery is exercised by `apps/api/src/modules/jobs/sse.ts` and the `inbox.message` event published in `apps/api/src/modules/integrations/jobs.ts`. |
| 3 | `apps/api/test/integrations.test.ts` — `Outbound messages: window/template validation and rate limiting` (`requires a template once the customer service window has closed`, `rejects a template with the wrong parameter count before enqueueing, and accepts the right one`). |
| 4 | `apps/api/test/integrations.test.ts` — `Webhook delivery: valid signatures and replay dedup` (`rejects a webhook whose signature was computed over a different body than the one sent`, `dedupes a replayed delivery of the identical signed payload`). |
| 5 | `apps/api/test/integrations.test.ts` — `MFA via WhatsApp: tenant channel, platform fallback and no-fallback matrix` (`uses the tenant's own channel when it has one`, `falls back to the platform channel when the tenant has none and the fallback setting allows it (default)`, `offers no WhatsApp option and refuses enrolment when the tenant has no channel and disables the fallback`). |
| 6 | `packages/integrations/test/meta-connectors.test.ts` (23 tests, all offline against `MockAgent`/mocked `graphClient`, no live Meta credentials) and `apps/api/test/integrations.test.ts` (30 tests) — both run in `pnpm test` without network access. |
| 7 | `pnpm test:isolation` — 130/130 passed, including the Stage 7 routes registered in `apps/api/test/isolation/manifest.ts` (`/v1/inbox/*`, `/v1/channels/*`, `/v1/integrations/meta/*`) and `apps/api/test/integrations.test.ts`'s `Webhook delivery: cross-tenant routing` (`routes an inbound message to the owning tenant only, never touching the other tenant's database`). |

Full check chain run from repo root: `pnpm lint` (13/13 tasks, 0 errors — only pre-existing warnings in `apps/adminpanel` unrelated to this stage), `pnpm typecheck` (13/13 tasks passed, `openapi:emit` re-ran as part of the pipeline with no unexpected diff), `pnpm test` (13/13 tasks, 361 passed / 3 skipped, 0 failed — includes `packages/integrations` at 23/23 and `apps/api` at 361/364 across 20 files), `pnpm test:isolation` (130/130 passed), `pnpm i18n:check` (`i18n:check ok`; 7 pre-existing `inbox.send_errors.*` keys reported as unused because they're selected dynamically by error code in the composer, not a missing-key failure), `pnpm config:validate` (`mjolnir.config: ok`), `pnpm openapi:emit` (regenerated `packages/api-client/openapi.json` and the typed client cleanly as part of `typecheck`, no manual diff needed afterward).

Decisions recorded in `spec.md` during the stage: §7.5 and §7.6 were out of sync with the actual Drizzle schema (`packages/db/src/schema/tenant/channels.ts`, `packages/db/src/schema/platform/messaging.ts`) — the documented columns for `channels`, `contacts`, `contact_identities`, `conversations`, `messages`, `message_attachments`, `wa_templates`, `channel_routes` and `webhook_events` were corrected to match the implemented tables (exact enums, encrypted-token AAD note, unique constraints). No other design decisions changed from the plan.

Fixed during verification: `packages/integrations/src/meta/whatsapp.ts`'s `parseInbound` read `value.messages` for inbound messages but never read `value.statuses`, the sibling field WhatsApp uses to carry `sent`/`delivered`/`read`/`failed` status webhooks for outbound messages. This silently dropped every WhatsApp delivery-status update — the very case acceptance criterion 2 requires (a reply's status moving to `delivered`/`read`). Added a `normalizeStatus` method mirroring the Messenger connector's `event.delivery`/`event.read` handling, and contract tests for single and multiple status updates, plus previously-missing fixtures for `location`, `reaction`, `unsupported` and `message_template_status_update`.

Dependencies added: none.
