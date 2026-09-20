/**
 * Read access to the settings registry values (spec §11.4). Stage 4 adds the settings API and
 * the write path; auth needs `security.mfa_policy` now.
 */
import { eq } from 'drizzle-orm';

import type { Db } from '@mjolnir/db';
import { settings } from '@mjolnir/db/schema/tenant';
import { getSetting } from '@mjolnir/schemas';

/** The stored value of a setting, or its registry default when the row is missing. */
export async function readSetting<T = unknown>(db: Db, key: string): Promise<T> {
  const definition = getSetting(key);
  if (!definition) throw new Error(`unknown setting "${key}"`);
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);
  return (row ? row.value : definition.default) as T;
}
