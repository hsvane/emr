/**
 * Translatable free text (spec §15.4). A table declares a field with `translatable()`, which adds
 * the field and its source-locale column `<field>_locale` next to it. The module that owns the
 * table registers the (`entity_type`, `field`) pair with `registerTranslatable()` in its repository,
 * so the translation service can read the source of any registered field generically.
 *
 * The write hook (detection of the source locale and enqueuing per the tenant's
 * `translation.mode`) needs `ctx` and the job queue, so it lives in the API
 * (`apps/api/src/modules/translations/hooks.ts`); this file only holds what the data layer owns.
 */
import { createHash } from 'node:crypto';

import { and, asc, gt, gte, inArray, isNotNull } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';

import { t } from './dsl/index.js';
import type { Db } from './types.js';

type TextColumn = ReturnType<typeof t.text>;

/** Longest locale tag stored (`pt-BR`, `zh-Hant`); locales come from `APP_SUPPORTED_LOCALES`. */
export const LOCALE_LENGTH = 10;

/**
 * Columns of a translatable field: `{ [field]: text(column), [field + 'Locale']: text(column + '_locale') }`.
 * Spread it into the table definition: `...translatable('notes', 'notes')`.
 */
export function translatable<F extends string>(
  field: F,
  column: string,
): Record<F, TextColumn> & Record<`${F}Locale`, TextColumn> {
  return {
    [field]: t.text(column),
    [`${field}Locale`]: t.text(`${column}_locale`, { length: LOCALE_LENGTH }),
  } as Record<F, TextColumn> & Record<`${F}Locale`, TextColumn>;
}

/** SHA-256 of the source text: a translation whose `source_hash` differs is stale (spec §15.4). */
export function sourceHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export interface TranslatableEntry {
  /** Singular entity name, the same one audit entries use (`message`, `contact`). */
  entityType: string;
  field: string;
  // Typed through pg-core like `Db` itself; the MariaDB DSL builds structurally equal objects.
  table: PgTable;
  id: PgColumn;
  text: PgColumn;
  locale: PgColumn;
  /** Last change of the row; lets the backfill task limit itself to recent content. */
  changedAt?: PgColumn;
  /**
   * Permission a principal needs to read the entity; the translation routes check it before they
   * reveal or request a translation, since they are not scoped to one module.
   */
  readPermission: string;
  /**
   * `organization_id` of the row, for entities scoped to an EMR organization (plan/14): the
   * translation routes then also require the row's organization to be in the caller's org scope.
   */
  organization?: PgColumn;
}

const registry = new Map<string, TranslatableEntry>();

const keyOf = (entityType: string, field: string) => `${entityType}.${field}`;

/** Registers a translatable field; a second registration of the same pair is a bug. */
export function registerTranslatable(entry: TranslatableEntry): TranslatableEntry {
  const key = keyOf(entry.entityType, entry.field);
  const existing = registry.get(key);
  if (existing && existing !== entry)
    throw new Error(`translatable field "${key}" is registered twice`);
  registry.set(key, entry);
  return entry;
}

export function translatableEntry(
  entityType: string,
  field: string,
): TranslatableEntry | undefined {
  return registry.get(keyOf(entityType, field));
}

export function translatableEntries(): TranslatableEntry[] {
  return [...registry.values()];
}

export interface TranslatableSource {
  id: string;
  text: string | null;
  locale: string | null;
}

/** Current source text and locale of `ids` for one registered field. */
export async function loadTranslatableSources(
  db: Db,
  entry: TranslatableEntry,
  ids: readonly string[],
): Promise<TranslatableSource[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({ id: entry.id, text: entry.text, locale: entry.locale })
    .from(entry.table)
    .where(inArray(entry.id, [...ids]));
  return rows as unknown as TranslatableSource[];
}

/** `entityId → organization_id` for entries that declare `organization`; empty otherwise. */
export async function translatableOrganizations(
  db: Db,
  entry: TranslatableEntry,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!entry.organization || ids.length === 0) return map;
  const rows = (await db
    .select({ id: entry.id, organizationId: entry.organization })
    .from(entry.table)
    .where(inArray(entry.id, [...ids]))) as unknown as { id: string; organizationId: string }[];
  for (const row of rows) map.set(row.id, row.organizationId);
  return map;
}

/**
 * Keyset page of rows that have text, in id order (`after` exclusive): the backfill task walks
 * every registered field with it. `since` needs `changedAt` on the entry and is ignored otherwise.
 */
export async function listTranslatableSources(
  db: Db,
  entry: TranslatableEntry,
  page: { after?: string; since?: Date; limit: number },
): Promise<TranslatableSource[]> {
  const rows = await db
    .select({ id: entry.id, text: entry.text, locale: entry.locale })
    .from(entry.table)
    .where(
      and(
        isNotNull(entry.text),
        page.after !== undefined ? gt(entry.id, page.after) : undefined,
        page.since !== undefined && entry.changedAt ? gte(entry.changedAt, page.since) : undefined,
      ),
    )
    .orderBy(asc(entry.id))
    .limit(page.limit);
  return rows as unknown as TranslatableSource[];
}
