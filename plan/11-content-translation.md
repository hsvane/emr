# Stage 11 — Content translation

## Goal

User-generated text is stored in the author's language and never modified, and readers can see it in their own language: machine translations are produced asynchronously by a tenant-chosen provider, cached by content hash, labelled in the UI, and can be reviewed by humans. The inbox is the first consumer.

## Scope

`packages/translation`, language detection, `content_translations` table, `translatable()` repository helper, translation job and API, tenant settings, `TranslatableText` component, translation-aware search, inbox integration.

## Depends on

Stages 5, 7 and 12.

## Tasks

### Package (§15.4)
- [ ] `packages/translation`: `TranslationProvider` interface; drivers `none`, `libretranslate`, `deepl`, `llm` (built on the `ChatProvider` of `packages/ai` from Stage 12, fixed system prompt, placeholder preservation; `TRANSLATION_LLM_*` keep selecting the translation-specific endpoint and model); factory from platform `TRANSLATION_*` with tenant override (`translation.provider`, `translation.provider_credentials`); all calls through `safeFetch`; contract tests with `MockAgent`.
- [ ] Language detection helper with `tinyld` (threshold, minimum length 20 chars) and a locale normalizer to `APP_SUPPORTED_LOCALES` plus any provider-supported extra locales.
- [ ] Glossary application: passed to providers that support it, enforced as a post-check otherwise.

### Schema and helper (§7.5, §15.4)
- [ ] Tenant table `content_translations` with the unique index; migrations for both dialects.
- [ ] `translatable(field)` in `packages/db`: adds `<field>_locale`, registers (`entity_type`, `field`) in the translation registry, write hook that computes `source_hash`, runs detection, and enqueues per tenant mode.
- [ ] Apply to `messages.body` and `contacts.notes` (inbox), documenting how a new module opts in.

### Settings (§11.4)
- [ ] Tenant settings `translation.provider`, `translation.provider_credentials` (secret), `translation.mode` (`off|on_demand|eager`), `translation.target_locales`, `translation.glossary`, `translation.allowed_entities`; panel pages generated from the registry with a provider health check button.

### Jobs and API
- [ ] Job `translation.translate` in the `translation` queue: hash check, provider call, upsert with `status = machine`, stale handling for reviewed rows, per-tenant rate limit and concurrency.
- [ ] `?translate=<locale>` support in list/detail routes of translatable entities returning `{ text, locale, translations }`; `POST /v1/translations/:entityType/:entityId/:field` (on demand), `PUT` for reviewed text (`translations.review`), `GET /v1/translations/review-queue`.
- [ ] Task type `translation.backfill` declared with `defineTask({ permission: 'translations.review', schedulable: true, sideEffects: 'mutation', paramsSchema: { entityTypes?, targetLocales?, since? } })` (§12.6): translates existing content in batches with progress, respects `allowed_entities`, per-tenant rate limit and the provider budget; the canonical example of a heavy task calling an external API.
- [ ] Audit entries for requests and reviews without content.

### Panel (§15.4, §16.2)
- [ ] `<TranslatableText>` component: best available text for the viewer's locale, origin badge (`original`, `machine`, `reviewed`, `stale`), *view original*, *translate now*, *edit translation*.
- [ ] Translations review queue page with side-by-side original and machine text.
- [ ] Inbox: incoming messages displayed through `TranslatableText`; composer option "translate my reply to the contact's locale" with preview before sending (the original reply is stored as written; the sent text is stored as the message body with `source_locale` of the contact).

### Search
- [ ] Inbox search over `messages.body` and `content_translations.text` for the viewer's locale; results tagged with the matched source.

### Tests
- [ ] Unit: detection thresholds, glossary post-check, LLM prompt guards (no additions), hash invalidation.
- [ ] Integration: `on_demand` caches for all viewers, `eager` enqueues for each target locale on create and update, editing the source marks reviewed rows stale, `allowed_entities` blocks external calls, provider failure leaves no partial row, both dialects.
- [ ] Isolation manifest updated for `/v1/translations/*`.

### Docs
- [ ] `docs/translation.md`: how to make a field translatable, privacy guidance per provider, the "codify before translating" rule with examples (enums, coded vocabularies, templated messages).

## Deliverables

- `packages/translation`, `content_translations`, helper, job, API, UI component, review queue, inbox integration, docs.

## Acceptance criteria

1. A tenant with `translation.provider = libretranslate` (compose profile) and `mode = on_demand`: an inbound WhatsApp message in Spanish is shown to an English-locale agent with *translate*; clicking it shows the English text with a `machine` badge; a second agent sees the cached translation without a new provider call (verified by request count).
2. With `mode = eager` and `target_locales = en,es`, a new contact note in Spanish gets an English row within the job's SLA; editing the note replaces the machine translation; a previously reviewed translation becomes `stale` instead of being overwritten.
3. A reviewer edits a translation; it shows as `reviewed`; the original text is byte-identical to what was written.
4. `mode = off` hides every translation control and enqueues nothing; `provider = none` at platform level with no tenant override behaves the same.
5. The glossary term "Mjolnir" is never translated by any driver (post-check test).
6. Search for a Spanish word finds a message whose original is English but whose Spanish translation contains it, and says so.
7. Isolation suite green; provider requests never include tenant, user or entity identifiers (asserted on the mock).

## Out of scope

Real-time translation of the UI catalogs (those are static), speech and image understanding (Stage 12), per-user provider choice, offline models (roadmap).

## Spec refs

§7.5, §11.4, §11.7, §12.5, §12.6, §13.5, §14.5, §15, §16.2, §18.
