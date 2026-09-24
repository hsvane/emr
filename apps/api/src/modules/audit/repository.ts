/**
 * `audit_log` access (spec §11.3). Inserts happen on the caller's `ctx.db.write`, which inside
 * `ctx.db.transaction()` is the open transaction. Nothing here updates; the only delete is the
 * retention export (`exportExpiredAudit`), which removes rows it has already written to storage.
 */
import { and, desc, eq, gte, inArray, lt, lte, or } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { auditLog } from '@mjolnir/db/schema/tenant';
import { ilike } from '@mjolnir/db/sql';
import type { AuditActorType, AuditEntry } from '@mjolnir/schemas';

import { escapeLike } from '../files/repository.js';

const contains = (value: string) => `%${escapeLike(value)}%`;

export interface AuditRow {
  actorType: AuditActorType;
  actorId: string | null;
  impersonatorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

export async function insertAuditEntry(db: Db, row: AuditRow): Promise<string> {
  const id = newId();
  await db.insert(auditLog).values({ id, ...row });
  return id;
}

export interface AuditFilters {
  actorType?: AuditActorType;
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
}

export interface AuditPage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}

export function toAuditEntry(row: typeof auditLog.$inferSelect): AuditEntry {
  return {
    id: row.id,
    actorType: row.actorType,
    actorId: row.actorId,
    impersonatorId: row.impersonatorId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before,
    after: row.after,
    ip: row.ip,
    userAgent: row.userAgent,
    requestId: row.requestId,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Returns up to `limit + 1` rows so the caller knows whether a next page exists. */
export async function listAuditEntries(
  db: Db,
  filters: AuditFilters,
  page: AuditPage,
): Promise<AuditEntry[]> {
  const conditions = [
    filters.actorType !== undefined ? eq(auditLog.actorType, filters.actorType) : undefined,
    filters.actorId !== undefined ? eq(auditLog.actorId, filters.actorId) : undefined,
    // Partial, case-insensitive matches: operators remember fragments ("login", "01a0c9").
    filters.action !== undefined ? ilike(auditLog.action, contains(filters.action)) : undefined,
    filters.entityType !== undefined
      ? ilike(auditLog.entityType, contains(filters.entityType))
      : undefined,
    filters.entityId !== undefined
      ? ilike(auditLog.entityId, contains(filters.entityId))
      : undefined,
    filters.from !== undefined ? gte(auditLog.createdAt, filters.from) : undefined,
    filters.to !== undefined ? lte(auditLog.createdAt, filters.to) : undefined,
    page.after !== undefined
      ? or(
          lt(auditLog.createdAt, page.after.createdAt),
          and(eq(auditLog.createdAt, page.after.createdAt), lt(auditLog.id, page.after.id)),
        )
      : undefined,
  ];
  const rows = await db
    .select()
    .from(auditLog)
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
    .limit(page.limit + 1);
  return rows.map(toAuditEntry);
}

/** Rows created before `before`, oldest first, bounded so the export runs in batches. */
export async function listExpiredAuditEntries(
  db: Db,
  before: Date,
  limit: number,
): Promise<AuditEntry[]> {
  const rows = await db
    .select()
    .from(auditLog)
    .where(lt(auditLog.createdAt, before))
    .orderBy(auditLog.createdAt, auditLog.id)
    .limit(limit);
  return rows.map(toAuditEntry);
}

/** The one sanctioned delete on `audit_log`: retention, after the rows were exported (spec §11.3). */
export async function deleteAuditEntries(db: Db, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(auditLog).where(inArray(auditLog.id, ids));
}
