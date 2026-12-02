# Content translation

How Cleft Care EMR translates text that people write: messages, notes, anything free-form. The design
is in `spec.md` §15.4. This page covers turning translation on, making a new field translatable,
and choosing a provider for the kind of data a tenant holds.

The panel's own labels and emails are not covered here. They come from the static catalogs in
`packages/i18n` (§15.2).

## 1. How it works

- **The original is never changed.** The text is stored as written, with its source locale in
  `<field>_locale`.
- **Translations are derived rows** in `content_translations`, one per entity, field and target
  locale. Each row records the `source_hash` of the text it was made from. When the source
  changes, the hash no longer matches and the row is **stale**.
- **Machine rows are replaced; reviewed rows are not.** A later translation overwrites a
  `machine` row. A `reviewed` row (a human edit) is never overwritten automatically. It shows as
  stale until someone reviews it again.
- **The source locale** defaults to the author's locale. For texts of 20 characters or more,
  `tinyld` also detects the language, and a confident result overrides the author's locale.
  Confident means a score of at least 0.7, or a lead of 2.5× over the runner-up with a score of
  at least 0.05, because tinyld's scores are not calibrated probabilities. Inbound messages set
  the contact's locale the same way.

### Modes (`translation.mode`)

| Mode | What happens |
|---|---|
| `off` | No controls, no jobs, no provider calls. |
| `on_demand` (default) | A reader clicks *Translate now*. The result is cached for every reader. |
| `eager` | Every new or edited field is queued for translation into each of `translation.target_locales`. |

A tenant whose effective provider is `none` behaves like `off`. Effective provider means the
platform setting `platform.translation.default_provider`, unless the tenant overrides it.

## 2. Turning it on

1. **Platform:** in the system tenant, open *Settings › Translation* and set
   `platform.translation.default_provider` and its `platform.translation.*` keys (formerly
   `TRANSLATION_*` in `mjolnir.config`); they apply without a restart. For self-hosted
   LibreTranslate, choose `libretranslate` there; the
   compose profile `libretranslate` runs it on `SERVICES_LIBRETRANSLATE_PORT`.
2. **Tenant:** open *Settings › Translation*. Pick the mode and the target languages, and add
   glossary terms. Then press **Test connection**.
3. **Reviewers** need the `translations.review` permission. The *Translations* page lists machine
   and stale translations next to their originals.

A tenant can use its own provider instead of the platform's. It sets `translation.provider` and
then, as needed:

- `translation.provider_base_url`: its LibreTranslate, OpenAI-compatible server or DeepL
  endpoint. It must be reachable on the public internet.
- `translation.provider_credentials`
- `translation.provider_model` (for `llm`)

Changing the URL or the credentials needs a recent step-up.

### Outbound HTTP and private addresses

Every provider call goes through `safeFetch` (§14.5). Only the hosts of
`platform.translation.libretranslate_url` and `platform.translation.llm_base_url` may resolve to a private or
loopback address, and only while the configuration comes entirely from the platform.
`safeFetch` allow-lists hosts by name, not port. If tenant URLs were exempt too, a tenant could
set `http://127.0.0.1:6379` and reach Redis. So a tenant URL that points at a private address
gets `blocked_host`.

## 3. Making a field translatable

Four steps. The inbox (`messages.body`, `contacts.notes`) is the reference implementation. The same procedure is packaged as the project skill `.claude/skills/make-field-translatable/`.

**1. Declare the columns** in the table (`packages/db/src/schema/tenant/*`). This adds the field
and its `<column>_locale` column:

```ts
import { translatable } from '../../translatable.js';

export const tickets = t.table('tickets', {
  id: t.id(),
  ...translatable('description', 'description'), // description + description_locale
  updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
});
```

Generate the migrations for both dialects (`pnpm db:generate:tenant`, and again with
`DB_DRIVER=mariadb`). Then bump both `schema-version.json` files.

**2. Register the field** in the module's repository. The registry is how the translation
routes, job and backfill read any field without knowing its module:

```ts
import { registerTranslatable } from '@mjolnir/db';

export const ticketDescriptionTranslatable = registerTranslatable({
  entityType: 'ticket',          // the singular name audit entries use
  field: 'description',
  table: tickets,
  id: tickets.id,
  text: tickets.description,
  locale: tickets.descriptionLocale,
  changedAt: tickets.updatedAt,  // lets `translation.backfill` filter by `since`
  readPermission: 'tickets.read', // checked before any translation of it is shown or requested
});
```

**3. Hook the writes** in the service. Detect the locale before the transaction, store it with
the text, and enqueue *after* the commit, so the job can find the row:

```ts
import { afterTranslatableWrite, detectSourceLocale } from '../translations/hooks.js';

const { locale } = await detectSourceLocale(ctx, config, body.description);
await ctx.db.transaction(async (tx) => {
  await tx.update(tickets).set({ description: body.description, descriptionLocale: locale })…;
  await ctx.audit({ … });
});
await afterTranslatableWrite(ctx, config, {
  entityType: 'ticket', entityId: id, field: 'description', sourceLocale: locale,
});
```

**4. Return and render it.** Accept `?translate=<locale>` on the read routes. Return the field
as `Type.Union([Type.String(), TranslatableText])` from `@mjolnir/schemas`, filled by
`translatableTexts()`. In the panel, render it with
`<TranslatableText value={…} locale={…} entity={{ entityType: 'ticket', entityId, field: 'description' }} />`.
Forms keep saving the original only.

Search that should match translations adds a subquery with
`entityIdsMatching(db, 'ticket', 'description', ctx.locale, term)`. `translations/repository.ts`
provides it; see `listConversationsPage` in the inbox.

The last step is an isolation-manifest entry for any new route (§18.3).

## 4. Codify before translating

Machine translation is the last resort (§15.4, principle 4). Before you make a field
translatable, ask whether it needs to be free text at all. Structured data renders natively in
every locale, never goes stale and never leaves the process.

| Instead of free text… | …model it as | Rendered with |
|---|---|---|
| "Status: waiting for customer" typed by an agent | an enum `status = 'waiting_customer'` | `t('enums:ticket_status.waiting_customer')` |
| A diagnosis written in prose | a coded vocabulary (ICD-10 `J45.9`, SNOMED CT) plus an optional note | the code system's own localized display names |
| "Your order 1234 ships on Friday" composed per customer | a template with parameters `order_shipped { orderId, date }` | the email/message template in the reader's locale, `Intl.DateTimeFormat` for the date |
| Tags like "urgent", "VIP" | a tag table with per-locale labels | the tag's label for the reader's locale |
| Quantities, prices, dates inside a sentence | separate typed fields | `Intl.NumberFormat` / `Intl.DateTimeFormat` |

Keep free text, and make it translatable, only for what really is prose: a customer's message,
an agent's note, a description.

## 5. Privacy by provider

A provider receives the text, the two locales and the tenant's glossary. It never receives a
tenant, user or entity identifier; the integration tests check this on the wire. The audit log
records that a translation was requested or reviewed, with locales and provider, never the text.

| Provider | Where the text goes | Use for |
|---|---|---|
| `libretranslate` (self-hosted) | Your own server; nothing leaves your network | Any data, including medical, legal and financial records |
| `llm` with a self-hosted OpenAI-compatible server | Your own server | Same as above; quality depends on the model |
| `deepl` | DeepL's servers (EU). DeepL Pro does not keep texts; the free API may use them to improve the service | Business content under a signed data-processing agreement (DeepL Pro) |
| `llm` with a hosted model API | The model vendor | Only under that vendor's data-processing agreement, with training on your data disabled |

For sensitive content, a tenant should use a self-hosted provider, or one it has a signed DPA
with (§15.4, principle 5). The platform never forces a provider on a tenant.
`translation.allowed_entities` limits which entity types may be sent at all. For example,
`["message"]` translates chat messages but never contact notes. `*` allows everything.

## 6. Glossary

`translation.glossary` maps terms to how they must appear in the translation:

- `{ "Cleft Care EMR": "Cleft Care EMR" }`: never translate this name.
- `{ "ticket": "caso" }`: always render this term one fixed way.

LibreTranslate and DeepL don't receive the glossary. Each term, along with placeholders
(`{{name}}`, `{name}`, `%s`) and URLs, is replaced by an opaque token before the call and
restored afterwards. The `llm` driver gets the glossary in its fixed system prompt. Every driver's
output is then checked: a lost placeholder, a translated glossary term, an empty answer or one
far longer than the source is rejected. Nothing is stored and the job retries.

## 7. Operations

- **Job:** `translation.translate` runs on the `translation` queue. The queue is fair per tenant
  (one job at a time per tenant and process) and retries 5 times with backoff.
- **Rate limit:** each tenant may make 120 provider calls per minute, across API and worker
  processes. The on-demand route answers `429` when the limit is reached; jobs retry later.
- **Backfill:** the task type `translation.backfill { entityTypes?, targetLocales?, since? }`
  (permission `translations.review`, schedulable) translates existing content in batches of 100.
  It skips rows that are already current, waits when the rate limit is reached, reports
  progress, and stops after 10 consecutive provider failures.
- **Errors:** `translation_disabled` (409), `translation_entity_not_allowed` (403),
  `translation_failed` (502, provider or guard failure), `translation_not_needed` (422).
