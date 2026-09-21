/**
 * SQL helpers that shared code may use instead of raw `sql` fragments (spec §7.1). Each helper
 * has one implementation per dialect under `src/dialects/<dialect>/sql.ts` (`LOWER(x) LIKE
 * LOWER(y)`, `JSON_UNQUOTE(JSON_EXTRACT(...))`, `UTC_TIMESTAMP(3)`, `ON DUPLICATE KEY UPDATE` for
 * MariaDB); this module dispatches to the one matching `DB_DRIVER` at import time, mirroring
 * `src/dsl/index.ts`.
 */
import * as mariadbSql from '../dialects/mariadb/sql.js';
import * as postgresSql from '../dialects/postgres/sql.js';

const driver = process.env.DB_DRIVER || 'postgres';
const impl = driver === 'mariadb' ? mariadbSql : postgresSql;

export const ilike = impl.ilike;
export const jsonGet = impl.jsonGet;
export const nowUtc = impl.nowUtc;
export const upsert = impl.upsert as typeof postgresSql.upsert;
export type UpsertClause = postgresSql.UpsertClause;

/**
 * Affected-row count of an `UPDATE`/`DELETE` with no `.returning()`. The two drivers hand back
 * different shapes for the same query: node-postgres resolves the awaited `db.update()`/
 * `db.delete()` to its own `QueryResult` with a `rowCount` property, while mysql2 resolves it to
 * the raw `[ResultSetHeader, FieldPacket[]]` tuple, with the count at `[0].affectedRows`. This
 * reads by shape rather than by `DB_DRIVER` so it stays correct if a caller runs a query on a
 * pool of the other dialect (tests spin up both in the same process).
 */
export function affectedRows(result: unknown): number {
  if (Array.isArray(result)) {
    const header = result[0] as { affectedRows?: number } | undefined;
    return Number(header?.affectedRows ?? 0);
  }
  const rowCount = (result as { rowCount?: number | null } | undefined)?.rowCount;
  return Number(rowCount ?? 0);
}
