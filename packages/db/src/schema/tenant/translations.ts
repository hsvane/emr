import { users } from './users.js';
import { t } from '../../dsl/index.js';
import { LOCALE_LENGTH } from '../../translatable.js';

/**
 * Derived translations of user-generated text (spec §15.4): one row per entity, field and target
 * locale. The original is never here — it stays in its own table, immutable. `source_hash` is the
 * hash of the source the row was made from; when it differs from the current source the row is
 * stale. `reviewed` rows are human edits and are never overwritten automatically.
 */
export const contentTranslations = t.table(
  'content_translations',
  {
    id: t.id(),
    entityType: t.text('entity_type', { length: 64 }).notNull(),
    entityId: t.uuidRef('entity_id').notNull(),
    field: t.text('field', { length: 64 }).notNull(),
    sourceLocale: t.text('source_locale', { length: LOCALE_LENGTH }).notNull(),
    targetLocale: t.text('target_locale', { length: LOCALE_LENGTH }).notNull(),
    sourceHash: t.text('source_hash', { length: 64 }).notNull(),
    text: t.text('text').notNull(),
    /** Driver that produced the machine text (`libretranslate`, `deepl`, `llm`); `human` once reviewed from scratch. */
    provider: t.text('provider', { length: 32 }).notNull(),
    status: t.enum('status', ['machine', 'reviewed']).notNull(),
    reviewedBy: t.uuidRef('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: t.timestamp('reviewed_at'),
    createdAt: t.timestamp('created_at').notNull().defaultNow(),
    updatedAt: t.timestamp('updated_at').notNull().defaultNow(),
  },
  (cols) => [
    t
      .unique('content_translations_entity_uq')
      .on(cols.entityType, cols.entityId, cols.field, cols.targetLocale),
    t.index('content_translations_search_idx').on(cols.entityType, cols.field, cols.targetLocale),
    t.index('content_translations_review_idx').on(cols.status, cols.updatedAt),
  ],
);
