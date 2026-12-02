---
name: make-field-translatable
description: Make a free-text field of a Cleft Care EMR module translatable (content translation, spec §15.4) — columns with translatable(), migrations for both dialects, registerTranslatable, locale detection and the eager hook after commit, ?translate= on read routes, <TranslatableText> in the panel, translation-aware search and the isolation manifest. Use whenever someone wants a new module's notes, descriptions, comments or messages to be readable in other languages, asks to "translate user content" for an entity, or adds a text field that readers in several languages will see — even if they don't say "translatable".
---

# Make a field translatable

The reference implementation is the inbox (`messages.body`, `contacts.notes`); read
`apps/api/src/modules/inbox/{repository,service,routes,schemas}.ts` alongside these steps. The
full reasoning lives in `docs/translation.md` §3 and `spec.md` §15.4 — if this skill and those
disagree, they win, and this file should be fixed in the same change.

## 0. Should it be free text at all?

Translation is the last resort (§15.4 principle 4). If the value can be an enum, a code system,
a template with parameters or typed fields, model it that way instead — see the table in
`docs/translation.md` §4. Only continue for genuine prose.

## 1. Columns

In `packages/db/src/schema/tenant/<table>.ts`, replace the text column with the helper, which adds
`<column>_locale` next to it:

```ts
import { translatable } from '../../translatable.js';
...translatable('description', 'description'),
```

Then generate migrations for **both** dialects and bump **both** `schema-version.json` files to
the same next number (hard rule 11):

```
pnpm db:generate:tenant
DB_DRIVER=mariadb pnpm --filter @mjolnir/db generate:tenant
```

Test fixtures that build `$inferSelect` rows need the new `<field>Locale: null`.

## 2. Register the field

In the module's `repository.ts` (it must be imported by both the API and the worker, which every
repository used by a `jobs.ts` is):

```ts
registerTranslatable({
  entityType: 'ticket',            // singular, same name the module's audit entries use
  field: 'description',
  table: tickets, id: tickets.id, text: tickets.description, locale: tickets.descriptionLocale,
  changedAt: tickets.updatedAt,    // lets translation.backfill honour `since`
  readPermission: 'tickets.read',  // translation routes check it before revealing anything
});
```

`readPermission` is a security boundary: pick the permission that reads the entity, not a broader one.

## 3. Hook the writes

In the service, for every create/update of the field:

1. `const { locale } = await detectSourceLocale(ctx, config, text)` **before** the transaction
   (it may call the provider for its locale list).
2. Store `<field>Locale: locale` with the text, audit as usual.
3. **After** the transaction commits: `await afterTranslatableWrite(ctx, config, { entityType, entityId, field, sourceLocale: locale })`.
   Enqueuing inside the transaction lets the job run before the row is visible.

Services get `config` from the route (`app.apiConfig.config`) or job (`job.services.config`).
Only call the hook when the text actually changed.

## 4. Read routes and schemas

- Querystring: accept `translate?: LocaleTag` (see `TranslateQuery` in the inbox schemas).
- Response: the field becomes `Type.Union([Type.String(), TranslatableText])` (import
  `TranslatableText` from `@mjolnir/schemas`; it has no `$id`, embed it inline) plus an optional
  `<field>Locale`.
- Fill it with `translatableTexts(ctx, config, entityType, field, items, locale)` from
  `modules/translations/service.ts`; fall back to the plain string when the map has no entry.

## 5. Panel

Render with `<TranslatableText value={row.description} locale={row.descriptionLocale} entity={{ entityType: 'ticket', entityId: row.id, field: 'description' }} onChanged={refetch} />`
and pass `translate` = `baseLanguage(i18n.language)` to the query only when
`me.features.translation.enabled`. Forms keep editing the original only.

## 6. Search (optional)

Add `inArray(table.id, entityIdsMatching(db, entityType, field, ctx.locale, term))` as an `or`
branch next to the original `ilike`, and tag results `original | translation` like
`listConversationsPage` / `conversationsMatchingOriginal`.

## 7. Before you finish

- Isolation manifest entry for any new route (hard rule 12).
- Tests: a write in `eager` mode creates the row; an edit marks a reviewed row stale; `?translate=` shape.
- `translation.allowed_entities` accepts the new `entityType` automatically when set to `*`; mention the new type in the settings help text if tenants should know it.
- `pnpm typecheck && pnpm test && pnpm test:isolation && pnpm i18n:check`.
