/**
 * Audit listing (spec §11.3, §10.4): keyset pagination on `(createdAt desc, id desc)` with a
 * signed cursor. Writing entries is `ctx.audit()`; there is no other write path.
 */
import type { Db } from '@mjolnir/db';
import type { AuditEntry } from '@mjolnir/schemas';

import { listAuditEntries, type AuditFilters } from './repository.js';
import type { AuditListQuery } from './schemas.js';
import { cursorCodec, type CursorCodec } from '../../lib/cursor.js';

interface AuditCursor extends Record<string, string> {
  createdAt: string;
  id: string;
}

const isAuditCursor = (value: unknown): value is AuditCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as AuditCursor).createdAt === 'string' &&
  typeof (value as AuditCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as AuditCursor).createdAt));

export function auditCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'audit');
}

export async function listAudit(
  db: Db,
  codec: CursorCodec,
  query: AuditListQuery,
): Promise<{ items: AuditEntry[]; nextCursor: string | null }> {
  const limit = query.limit ?? 50;
  const filters: AuditFilters = {};
  if (query.actorType !== undefined) filters.actorType = query.actorType;
  if (query.actorId !== undefined) filters.actorId = query.actorId;
  if (query.action !== undefined) filters.action = query.action;
  if (query.entityType !== undefined) filters.entityType = query.entityType;
  if (query.entityId !== undefined) filters.entityId = query.entityId;
  if (query.from !== undefined) filters.from = new Date(query.from);
  if (query.to !== undefined) filters.to = new Date(query.to);

  const after = query.cursor !== undefined ? codec.decode(query.cursor, isAuditCursor) : undefined;
  const rows = await listAuditEntries(db, filters, {
    limit,
    ...(after ? { after: { createdAt: new Date(after.createdAt), id: after.id } } : {}),
  });
  const items = rows.slice(0, limit);
  const last = items[items.length - 1];
  const nextCursor =
    rows.length > limit && last ? codec.encode({ createdAt: last.createdAt, id: last.id }) : null;
  return { items, nextCursor };
}
