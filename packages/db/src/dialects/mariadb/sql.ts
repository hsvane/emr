/**
 * MariaDB implementations of the SQL helpers of `src/sql/` (spec §7.1).
 * MySQL/MariaDB-specific syntax is allowed here and nowhere else in shared code.
 * These mirror the Postgres versions in `dialects/postgres/sql.ts`.
 */
import { type AnyColumn, type SQL, sql } from 'drizzle-orm';

/**
 * Case-insensitive LIKE search. MySQL doesn't have ILIKE; by default collation is case-insensitive,
 * but we use LOWER() to be explicit and match Postgres behavior.
 */
export function ilike(column: AnyColumn, pattern: string): SQL {
  return sql`LOWER(${column}) like LOWER(${pattern})`;
}

/**
 * Extract a value from a JSON document. MariaDB/MySQL use JSON_EXTRACT and JSON_UNQUOTE.
 * For the last key we unquote to get the string value; intermediate keys stay as JSON.
 */
export function jsonGet(column: AnyColumn, path: readonly string[]): SQL {
  if (path.length === 0) return sql`${column}`;
  const jsonPath = `$${path.map((key) => `.${key}`).join('')}`;
  const expr = sql`JSON_EXTRACT(${column}, ${jsonPath})`;
  // Unquote the result to get a string value (the final ->> in Postgres)
  return sql`JSON_UNQUOTE(${expr})`;
}

/**
 * Current UTC time with millisecond precision (`datetime(3)`).
 * MariaDB/MySQL UTC_TIMESTAMP() returns the current time in UTC.
 */
export function nowUtc(): SQL {
  return sql`UTC_TIMESTAMP(3)`;
}

export interface UpsertClause {
  /** Columns that identify the row (a primary key or unique index). */
  target: readonly AnyColumn[];
  /** Columns to overwrite on conflict; the rest keep their stored value. */
  set: Record<string, SQL | unknown>;
}

/**
 * `insert(...).values(...)` continuation: `ON DUPLICATE KEY UPDATE ...`.
 * MariaDB/MySQL uses INSERT ... ON DUPLICATE KEY UPDATE instead of ON CONFLICT.
 * Note: MariaDB doesn't use the `target` in the same way Postgres does, but we accept
 * it for API compatibility.
 */
export function upsert<TBuilder extends { onDuplicateKeyUpdate(config: never): unknown }>(
  insert: TBuilder,
  clause: UpsertClause,
): ReturnType<TBuilder['onDuplicateKeyUpdate']> {
  // Drizzle types `set` per table; the clause is validated by the caller's column references.
  // For MariaDB, we only need the `set` part of the config.
  const builder = insert as unknown as { onDuplicateKeyUpdate(config: UpsertConfig): unknown };
  return builder.onDuplicateKeyUpdate({ set: clause.set }) as ReturnType<
    TBuilder['onDuplicateKeyUpdate']
  >;
}

interface UpsertConfig {
  set: Record<string, unknown>;
}
