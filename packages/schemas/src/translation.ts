/**
 * Content translation DTOs (spec §15.4), shared by the API and the panel.
 */
import { type Static, Type } from '@sinclair/typebox';

import { Id, NullableTimestamp, Timestamp } from './common.js';
import { TranslationMode } from './settings.js';

export const LocaleTag = Type.String({
  minLength: 2,
  maxLength: 10,
  pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?$',
});

export const TranslationStatus = Type.Union([Type.Literal('machine'), Type.Literal('reviewed')]);
export type TranslationStatus = Static<typeof TranslationStatus>;

/** One stored translation of a field as a reader sees it; `stale` = made from an older source. */
export const TranslationVariant = Type.Object({
  text: Type.String(),
  status: TranslationStatus,
  stale: Type.Boolean(),
  provider: Type.String(),
  updatedAt: Timestamp,
});
export type TranslationVariant = Static<typeof TranslationVariant>;

/**
 * A translatable field as returned when the client asks with `?translate=<locale>`: the original
 * (immutable) text, its source locale, and the stored translations for the requested locale.
 * Embedded inline in the entity schemas (no `$id`), so any module can use it without registering it.
 */
export const TranslatableText = Type.Object({
  text: Type.String(),
  locale: Type.Union([Type.String(), Type.Null()]),
  translations: Type.Record(Type.String(), TranslationVariant),
});
export type TranslatableText = Static<typeof TranslatableText>;

const translationFields = {
  entityType: Type.String(),
  entityId: Id,
  field: Type.String(),
  sourceLocale: Type.String(),
  targetLocale: Type.String(),
  text: Type.String(),
  status: TranslationStatus,
  stale: Type.Boolean(),
  provider: Type.String(),
  reviewedBy: Type.Union([Id, Type.Null()]),
  reviewedAt: NullableTimestamp,
  updatedAt: Timestamp,
};

export const Translation = Type.Object(translationFields, { $id: 'Translation' });
export type Translation = Static<typeof Translation>;

export const TranslationParams = Type.Object({
  entityType: Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9_]*$' }),
  entityId: Id,
  field: Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9_]*$' }),
});
export type TranslationParams = Static<typeof TranslationParams>;

export const RequestTranslationBody = Type.Object({ targetLocale: LocaleTag });
export type RequestTranslationBody = Static<typeof RequestTranslationBody>;

export const ReviewTranslationBody = Type.Object({
  targetLocale: LocaleTag,
  text: Type.String({ minLength: 1, maxLength: 65_535 }),
});
export type ReviewTranslationBody = Static<typeof ReviewTranslationBody>;

export const ReviewQueueFilter = Type.Union([
  Type.Literal('machine'),
  Type.Literal('stale'),
  Type.Literal('reviewed'),
]);
export type ReviewQueueFilter = Static<typeof ReviewQueueFilter>;

export const ReviewQueueQuery = Type.Object({
  status: Type.Optional(ReviewQueueFilter),
  targetLocale: Type.Optional(LocaleTag),
  entityType: Type.Optional(Type.String({ maxLength: 64 })),
  cursor: Type.Optional(Type.String({ maxLength: 512 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 25 })),
});
export type ReviewQueueQuery = Static<typeof ReviewQueueQuery>;

export const ReviewQueueItem = Type.Object(
  {
    translation: Type.Object(translationFields),
    /** The source as it is now; `null` when the entity was deleted. */
    original: Type.Union([
      Type.Object({ text: Type.String(), locale: Type.Union([Type.String(), Type.Null()]) }),
      Type.Null(),
    ]),
  },
  { $id: 'ReviewQueueItem' },
);
export type ReviewQueueItem = Static<typeof ReviewQueueItem>;

export const TranslationHealth = Type.Object(
  {
    provider: Type.String(),
    ok: Type.Boolean(),
    supportedLocales: Type.Array(Type.String()),
  },
  { $id: 'TranslationHealth' },
);
export type TranslationHealth = Static<typeof TranslationHealth>;

/** `/auth/me` feature flags: `enabled` = mode is not `off` and a provider is configured. */
export const TranslationFeatures = Type.Object({
  enabled: Type.Boolean(),
  mode: TranslationMode,
  targetLocales: Type.Array(Type.String()),
});
export type TranslationFeatures = Static<typeof TranslationFeatures>;
