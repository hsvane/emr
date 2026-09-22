/**
 * `content_translations` data access (spec §7.5, §15.4). Every function takes a `Db` from
 * `ctx.db` (hard rule 2); tenant scoping is the database itself.
 */
import { and, desc, eq, inArray, lt, or, type SQL } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { contentTranslations } from '@mjolnir/db/schema/tenant';
import { ilike, upsert } from '@mjolnir/db/sql';

export type TranslationRow = typeof contentTranslations.$inferSelect;

export interface TranslationKey {
  entityType: string;
  entityId: string;
  field: string;
  targetLocale: string;
}

export async function findTranslation(db: Db, key: TranslationKey): Promise<TranslationRow | null> {
  const [row] = await db
    .select()
    .from(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, key.entityType),
        eq(contentTranslations.entityId, key.entityId),
        eq(contentTranslations.field, key.field),
        eq(contentTranslations.targetLocale, key.targetLocale),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Stored translations of one field for many entities into one locale (`?translate=`). */
export async function findTranslationsFor(
  db: Db,
  entityType: string,
  field: string,
  entityIds: readonly string[],
  targetLocale: string,
): Promise<TranslationRow[]> {
  if (entityIds.length === 0) return [];
  return db
    .select()
    .from(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, entityType),
        eq(contentTranslations.field, field),
        eq(contentTranslations.targetLocale, targetLocale),
        inArray(contentTranslations.entityId, [...entityIds]),
      ),
    );
}

export interface UpsertTranslation extends TranslationKey {
  sourceLocale: string;
  sourceHash: string;
  text: string;
  provider: string;
  status: 'machine' | 'reviewed';
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

/** Inserts or replaces the row of `(entity_type, entity_id, field, target_locale)`. */
export async function upsertTranslation(db: Db, row: UpsertTranslation, at: Date): Promise<void> {
  const values = { ...row, updatedAt: at };
  await upsert(db.insert(contentTranslations).values({ id: newId(), createdAt: at, ...values }), {
    target: [
      contentTranslations.entityType,
      contentTranslations.entityId,
      contentTranslations.field,
      contentTranslations.targetLocale,
    ],
    set: {
      sourceLocale: values.sourceLocale,
      sourceHash: values.sourceHash,
      text: values.text,
      provider: values.provider,
      status: values.status,
      reviewedBy: values.reviewedBy,
      reviewedAt: values.reviewedAt,
      updatedAt: values.updatedAt,
    },
  });
}

export interface TranslationPage {
  status?: 'machine' | 'reviewed';
  targetLocale?: string;
  entityType?: string;
  /** Exclusive keyset: rows strictly before `(updatedAt, id)` in `updatedAt desc, id desc`. */
  after?: { updatedAt: Date; id: string };
  limit: number;
}

/** A page of translations newest first, `limit + 1` rows so the caller can tell a next page exists. */
export async function listTranslations(db: Db, page: TranslationPage): Promise<TranslationRow[]> {
  const conditions: (SQL | undefined)[] = [
    page.status ? eq(contentTranslations.status, page.status) : undefined,
    page.targetLocale ? eq(contentTranslations.targetLocale, page.targetLocale) : undefined,
    page.entityType ? eq(contentTranslations.entityType, page.entityType) : undefined,
    page.after
      ? or(
          lt(contentTranslations.updatedAt, page.after.updatedAt),
          and(
            eq(contentTranslations.updatedAt, page.after.updatedAt),
            lt(contentTranslations.id, page.after.id),
          ),
        )
      : undefined,
  ];
  return db
    .select()
    .from(contentTranslations)
    .where(and(...conditions))
    .orderBy(desc(contentTranslations.updatedAt), desc(contentTranslations.id))
    .limit(page.limit + 1);
}

/** Escapes the LIKE wildcards of a user-supplied search term. */
const escapeLike = (value: string) => value.replace(/[%_\\]/g, '\\$&');

/**
 * Entity ids whose translation of `field` into `targetLocale` contains `term` (case-insensitive,
 * dialect-agnostic `ilike` helper, spec §7.1). Used as a subquery by translation-aware search.
 */
export function entityIdsMatching(
  db: Db,
  entityType: string,
  field: string,
  targetLocale: string,
  term: string,
) {
  return db
    .select({ id: contentTranslations.entityId })
    .from(contentTranslations)
    .where(
      and(
        eq(contentTranslations.entityType, entityType),
        eq(contentTranslations.field, field),
        eq(contentTranslations.targetLocale, targetLocale),
        ilike(contentTranslations.text, `%${escapeLike(term)}%`),
      ),
    );
}
