/**
 * `encryption_keys` metadata (spec §14.4, system database only). The key material itself lives
 * in `SECURITY_ENCRYPTION_KEYS`, not here — this table only tracks which kids exist and whether
 * they've been retired, so `crypto.rotate` knows when it's safe to stop covering an old key.
 */
import { and, eq, isNull, ne } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { encryptionKeys } from '@mjolnir/db/schema/platform';

export type EncryptionKeyRow = typeof encryptionKeys.$inferSelect;

export async function listEncryptionKeys(db: Db): Promise<EncryptionKeyRow[]> {
  return db.select().from(encryptionKeys).orderBy(encryptionKeys.createdAt);
}

/**
 * Inserts the metadata row for `kid` if it doesn't exist yet. Select-then-insert, not an upsert
 * (CLAUDE.md rule 5): acceptable here since a kid's row is only ever created once, by the
 * rotation task itself.
 */
export async function ensureEncryptionKeyRow(db: Db, kid: string, at: Date): Promise<boolean> {
  const [existing] = await db
    .select({ kid: encryptionKeys.kid })
    .from(encryptionKeys)
    .where(eq(encryptionKeys.kid, kid))
    .limit(1);
  if (existing) return false;
  await db.insert(encryptionKeys).values({ kid, createdAt: at, retiredAt: null, rotatedBy: null });
  return true;
}

/** Every kid other than `activeKid` that isn't retired yet. */
export async function listRetirableKeys(db: Db, activeKid: string): Promise<EncryptionKeyRow[]> {
  return db
    .select()
    .from(encryptionKeys)
    .where(and(ne(encryptionKeys.kid, activeKid), isNull(encryptionKeys.retiredAt)));
}

/** Marks `kid` retired; a no-op if it's already retired (guards a re-run of the task). */
export async function retireEncryptionKey(
  db: Db,
  kid: string,
  rotatedBy: string | null,
  at: Date,
): Promise<void> {
  await db
    .update(encryptionKeys)
    .set({ retiredAt: at, rotatedBy })
    .where(and(eq(encryptionKeys.kid, kid), isNull(encryptionKeys.retiredAt)));
}
