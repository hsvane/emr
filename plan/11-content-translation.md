# Stage 11 — Content translation

## Goal

User-generated text is stored in the author's language and never modified, and readers can see it in their own language: machine translations are produced asynchronously by a tenant-chosen provider, cached by content hash, labelled in the UI, and can be reviewed by humans. The inbox is the first consumer.

## Scope

`packages/translation`, language detection, `content_translations` table, `translatable()` repository helper, translation job and API, tenant settings, `TranslatableText` component, translation-aware search, inbox integration.

## Depends on

Stages 5, 7 and 12.

## Tasks

### Package (§15.4)
- [x] `packages/translation`: `TranslationProvider` interface; drivers `none`, `libretranslate`, `deepl`, `llm` (built on the `ChatProvider` of `packages/ai` from Stage 12, fixed system prompt, placeholder preservation; `TRANSLATION_LLM_*` keep selecting the translation-specific endpoint and model); factory from platform `TRANSLATION_*` with tenant override (`translation.provider`, `translation.provider_credentials`); all calls through `safeFetch`; contract tests with `MockAgent`.
- [x] Language detection helper with `tinyld` (threshold, minimum length 20 chars) and a locale normalizer to `APP_SUPPORTED_LOCALES` plus any provider-supported extra locales.
- [x] Glossary application: passed to providers that support it, enforced as a post-check otherwise.

### Schema and helper (§7.5, §15.4)
- [x] Tenant table `content_translations` with the unique index; migrations for both dialects.
- [x] `translatable(field)` in `packages/db`: adds `<field>_locale`, registers (`entity_type`, `field`) in the translation registry, write hook that computes `source_hash`, runs detection, and enqueues per tenant mode.
- [x] Apply to `messages.body` and `contacts.notes` (inbox), documenting how a new module opts in.

### Settings (§11.4)
- [x] Tenant settings `translation.provider`, `translation.provider_credentials` (secret), `translation.mode` (`off|on_demand|eager`), `translation.target_locales`, `translation.glossary`, `translation.allowed_entities`; panel pages generated from the registry with a provider health check button.

### Jobs and API
- [x] Job `translation.translate` in the `translation` queue: hash check, provider call, upsert with `status = machine`, stale handling for reviewed rows, per-tenant rate limit and concurrency.
- [x] `?translate=<locale>` support in list/detail routes of translatable entities returning `{ text, locale, translations }`; `POST /v1/translations/:entityType/:entityId/:field` (on demand), `PUT` for reviewed text (`translations.review`), `GET /v1/translations/review-queue`.
- [x] Task type `translation.backfill` declared with `defineTask({ permission: 'translations.review', schedulable: true, sideEffects: 'mutation', paramsSchema: { entityTypes?, targetLocales?, since? } })` (§12.6): translates existing content in batches with progress, respects `allowed_entities`, per-tenant rate limit and the provider budget; the canonical example of a heavy task calling an external API.
- [x] Audit entries for requests and reviews without content.

### Panel (§15.4, §16.2)
- [x] `<TranslatableText>` component: best available text for the viewer's locale, origin badge (`original`, `machine`, `reviewed`, `stale`), *view original*, *translate now*, *edit translation*.
- [x] Translations review queue page with side-by-side original and machine text.
- [x] Inbox: incoming messages displayed through `TranslatableText`; composer option "translate my reply to the contact's locale" with preview before sending (the original reply is stored as written; the sent text is stored as the message body with `source_locale` of the contact).

### Search
- [x] Inbox search over `messages.body` and `content_translations.text` for the viewer's locale; results tagged with the matched source.

### Tests
- [x] Unit: detection thresholds, glossary post-check, LLM prompt guards (no additions), hash invalidation.
- [x] Integration: `on_demand` caches for all viewers, `eager` enqueues for each target locale on create and update, editing the source marks reviewed rows stale, `allowed_entities` blocks external calls, provider failure leaves no partial row, both dialects.
- [x] Isolation manifest updated for `/v1/translations/*`.

### Docs
- [x] `docs/translation.md`: how to make a field translatable, privacy guidance per provider, the "codify before translating" rule with examples (enums, coded vocabularies, templated messages).

## Deliverables

- `packages/translation`, `content_translations`, helper, job, API, UI component, review queue, inbox integration, docs.

## Acceptance criteria

1. A tenant with `translation.provider = libretranslate` (compose profile) and `mode = on_demand`: an inbound WhatsApp message in Spanish is shown to an English-locale agent with *translate*; clicking it shows the English text with a `machine` badge; a second agent sees the cached translation without a new provider call (verified by request count).
2. With `mode = eager` and `target_locales = en,es`, a new contact note in Spanish gets an English row within the job's SLA; editing the note replaces the machine translation; a previously reviewed translation becomes `stale` instead of being overwritten.
3. A reviewer edits a translation; it shows as `reviewed`; the original text is byte-identical to what was written.
4. `mode = off` hides every translation control and enqueues nothing; `provider = none` at platform level with no tenant override behaves the same.
5. The glossary term "Cleft Care EMR" is never translated by any driver (post-check test).
6. Search for a Spanish word finds a message whose original is English but whose Spanish translation contains it, and says so.
7. Isolation suite green; provider requests never include tenant, user or entity identifiers (asserted on the mock).

## Out of scope

Real-time translation of the UI catalogs (those are static), speech and image understanding (Stage 12), per-user provider choice, offline models (roadmap).

## Spec refs

§7.5, §11.4, §11.7, §12.5, §12.6, §13.5, §14.5, §15, §16.2, §18.

## Status

**Done — 2026-09-22**, on Postgres. MariaDB is only partly verified, because of Stage 10 defects (see below).

| # | Result |
|---|---|
| 1 | Pass against a mock LibreTranslate server (`apps/api/test/translation.test.ts`). A real signed WhatsApp webhook carries a Spanish message. It is stored with `body_locale = es` and the contact becomes `es`. `?translate=en` shows it untranslated. `POST /v1/translations/message/:id/body` returns the English text as `machine`. A second agent gets the cached row: the mock's `/translate` count stays at 1. Not tested against the real `libretranslate` container (its model download was not run in this session). |
| 2 | Pass. In `eager` mode with `en,es`, a Spanish note produces exactly one `en` machine row; the job runs inline on the test queue. Editing the note replaces it. After a review, a further edit leaves the reviewed text intact and marks it `stale`, and the provider is not called. |
| 3 | Pass. The review shows as `reviewed` with `reviewedBy`, and `contacts.notes` equals the written text byte for byte. |
| 4 | Pass. With `mode = off`, `/auth/me` reports `enabled: false`, nothing is enqueued, no row is written and the route answers 409. With the platform set to `none` and no tenant override, the result is the same: `enabled: false`, health `none`/not ok. The panel hides the review nav entry and `TranslatableText` controls when `enabled` is false. |
| 5 | Pass. Package tests show the term never reaches `libretranslate`/`deepl` (it is masked and restored), and an `llm` output that translates it is rejected. The API test shows the translated note keeps "Cleft Care EMR" and the provider request lacks it. |
| 6 | Pass. Searching `entrega` as a Spanish viewer finds an English message through its Spanish translation (`searchMatch: translation`). Searching `delivery` finds it as `original`. |
| 7 | Pass. The isolation suite passes (180) with `/v1/translations/*` and `translate-reply` in the manifest. The provider wire contains none of the tenant, message, conversation, contact, user or channel ids. |

**Decisions recorded in spec.md §15.4:**
- Detection counts as confident at a score ≥ 0.7, or with a 2.5× lead and a score ≥ 0.05. tinyld's scores are uncalibrated.
- Glossary terms and placeholders are masked as tokens, followed by a post-check.
- Platform translation hosts are allow-listed only for platform-sourced configs.
- `stale` is derived, not stored.
- The on-demand route uses `session` plus the entity's `readPermission`.
- Hooks enqueue after the commit.
- The rate limit is 120 provider calls per minute per tenant.
- `translate-reply` is added, and translated sends keep the agent's text as the reviewed translation.

The skill `.claude/skills/make-field-translatable/` packages `docs/translation.md` §3.

**MariaDB.** Running this suite against a real MariaDB 11 exposed a Stage 10 bug. Unbounded `text` was `varchar(65535)`, which strict mode rejects, so no MariaDB database could be migrated. This is fixed in commit "Stage 10 fix: MariaDB unbounded text is mediumtext". After the fix, the full API suite on MariaDB still had 22 failures in 9 files, all in pre-Stage-11 code or test helpers. They were fixed on 2026-09-23 (see `10-mariadb.md` Status). `translation.test.ts` now passes on MariaDB with the rest of the suite.

Criterion 1 was retried against the real `libretranslate` container on 2026-09-23 and did not complete. The container's model download failed twice with `IncompleteRead` from the upstream model server, a network problem. The mock-server evidence above still stands.
