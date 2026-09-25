/**
 * `files` access (spec §11.5). Rows describe objects the tenant's storage holds; several rows may
 * share one `storage_key` (sha256 dedupe), so an object is only removed once no row points at it.
 */
import { and, desc, eq, inArray, isNotNull, isNull, like, lt, lte, ne, or, sql } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { files } from '@mjolnir/db/schema/tenant';
import { affectedRows, ilike } from '@mjolnir/db/sql';
import type { FileRecord } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type FileRow = typeof files.$inferSelect;

/** Escapes the LIKE wildcards of a user-supplied search term. */
export const escapeLike = (value: string) => value.replace(/[%_\\]/g, '\\$&');

export function toFileRecord(row: FileRow): FileRecord {
  return {
    id: row.id,
    storageDriver: row.storageDriver,
    originalName: row.originalName,
    mime: row.mime,
    size: row.size,
    sha256: row.sha256,
    visibility: row.visibility,
    ownerId: row.ownerId,
    createdAt: iso(row.createdAt),
    deletedAt: isoOrNull(row.deletedAt),
  };
}

export interface FileFilters {
  q?: string;
  mime?: string;
  visibility?: FileRow['visibility'];
  ownerId?: string;
  includeDeleted?: boolean;
}

export interface FilePage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}

/** Returns up to `limit + 1` rows so the caller knows whether a next page exists. */
export async function listFiles(db: Db, filters: FileFilters, page: FilePage): Promise<FileRow[]> {
  const conditions = [
    filters.includeDeleted ? undefined : isNull(files.deletedAt),
    filters.q !== undefined ? ilike(files.originalName, `%${escapeLike(filters.q)}%`) : undefined,
    filters.mime !== undefined
      ? filters.mime.endsWith('/')
        ? like(files.mime, `${escapeLike(filters.mime)}%`)
        : eq(files.mime, filters.mime)
      : undefined,
    filters.visibility !== undefined ? eq(files.visibility, filters.visibility) : undefined,
    filters.ownerId !== undefined ? eq(files.ownerId, filters.ownerId) : undefined,
    page.after !== undefined
      ? or(
          lt(files.createdAt, page.after.createdAt),
          and(eq(files.createdAt, page.after.createdAt), lt(files.id, page.after.id)),
        )
      : undefined,
  ];
  return db
    .select()
    .from(files)
    .where(and(...conditions))
    .orderBy(desc(files.createdAt), desc(files.id))
    .limit(page.limit + 1);
}

export async function findFileById(db: Db, id: string): Promise<FileRow | null> {
  const [row] = await db.select().from(files).where(eq(files.id, id)).limit(1);
  return row ?? null;
}

/** Live (not soft-deleted) rows among `ids`; unknown or deleted ids are simply absent. */
export async function findLiveFilesByIds(db: Db, ids: string[]): Promise<FileRow[]> {
  if (ids.length === 0) return [];
  return db
    .select()
    .from(files)
    .where(and(inArray(files.id, ids), isNull(files.deletedAt)));
}

/** The newest live row with this content, whose object the new upload can share. */
export async function findLiveBySha256(db: Db, sha256: string): Promise<FileRow | null> {
  const [row] = await db
    .select()
    .from(files)
    .where(and(eq(files.sha256, sha256), isNull(files.deletedAt)))
    .orderBy(desc(files.createdAt), desc(files.id))
    .limit(1);
  return row ?? null;
}

export async function insertFile(
  db: Db,
  row: Omit<FileRow, 'createdAt' | 'deletedAt'>,
): Promise<FileRow> {
  const full: FileRow = { ...row, createdAt: new Date(), deletedAt: null };
  await db.insert(files).values(full);
  return full;
}

export async function updateVisibility(
  db: Db,
  id: string,
  visibility: FileRow['visibility'],
): Promise<void> {
  await db.update(files).set({ visibility }).where(eq(files.id, id));
}

/** Sets `deleted_at`; false when the row was already deleted. */
export async function softDeleteFile(db: Db, id: string, now: Date): Promise<boolean> {
  const result = await db
    .update(files)
    .set({ deletedAt: now })
    .where(and(eq(files.id, id), isNull(files.deletedAt)));
  return affectedRows(result) > 0;
}

/** Soft-deleted rows older than `before`, oldest first, bounded so the purge runs in batches. */
export async function listPurgeable(db: Db, before: Date, limit: number): Promise<FileRow[]> {
  return db
    .select()
    .from(files)
    .where(and(isNotNull(files.deletedAt), lte(files.deletedAt, before)))
    .orderBy(files.deletedAt, files.id)
    .limit(limit);
}

/** Whether another row (any state) still points at the object; purging must keep it then. */
export async function isStorageKeyShared(
  db: Db,
  storageKey: string,
  exceptId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(files)
    .where(and(eq(files.storageKey, storageKey), ne(files.id, exceptId)));
  return Number(row?.count ?? 0) > 0;
}

export async function deleteFileRow(db: Db, id: string): Promise<void> {
  await db.delete(files).where(eq(files.id, id));
}

export async function countFiles(db: Db): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)` })
    .from(files)
    .where(isNull(files.deletedAt));
  return Number(row?.count ?? 0);
}
