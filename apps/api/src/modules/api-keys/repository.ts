/**
 * `api_keys` access (spec §9.5). The key itself is never stored: only `prefix` (for display) and
 * the SHA-256 of the full key.
 */
import { and, desc, eq, isNull } from 'drizzle-orm';

import { newId, type Db } from '@mjolnir/db';
import { apiKeys } from '@mjolnir/db/schema/tenant';
import { affectedRows } from '@mjolnir/db/sql';
import type { ApiKey } from '@mjolnir/schemas';

import { iso, isoOrNull } from '../../lib/schemas.js';

export type ApiKeyRow = typeof apiKeys.$inferSelect;

export function toApiKey(row: ApiKeyRow): ApiKey {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    scopes: [...row.scopes].sort(),
    createdBy: row.createdBy,
    lastUsedAt: isoOrNull(row.lastUsedAt),
    expiresAt: isoOrNull(row.expiresAt),
    revokedAt: isoOrNull(row.revokedAt),
    createdAt: iso(row.createdAt),
  };
}

export async function listApiKeys(db: Db): Promise<ApiKeyRow[]> {
  return db.select().from(apiKeys).orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
}

export async function findApiKeyById(db: Db, id: string): Promise<ApiKeyRow | null> {
  const [row] = await db.select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
  return row ?? null;
}

export async function insertApiKey(
  db: Db,
  row: Pick<ApiKeyRow, 'name' | 'prefix' | 'keyHash' | 'scopes' | 'createdBy' | 'expiresAt'>,
): Promise<ApiKeyRow> {
  const full: ApiKeyRow = {
    id: newId(),
    ...row,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: new Date(),
  };
  await db.insert(apiKeys).values(full);
  return full;
}

/** Sets `revoked_at`; false when the key was already revoked. */
export async function revokeApiKey(db: Db, id: string, now: Date): Promise<boolean> {
  const result = await db
    .update(apiKeys)
    .set({ revokedAt: now })
    .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)));
  return affectedRows(result) > 0;
}
