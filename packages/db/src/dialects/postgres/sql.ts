/**
 * Postgres implementations of the SQL helpers of `src/sql/` (spec §7.1). Postgres-only syntax
 * (`ILIKE`, `jsonb` operators, `ON CONFLICT`) is allowed here and nowhere else in shared code.
 */
import { type AnyColumn, type SQL, sql } from 'drizzle-orm';

export function ilike(column: AnyColumn, pattern: string): SQL {
  return sql`${column} ilike ${pattern}`;
}

export function jsonGet(column: AnyColumn, path: readonly string[]): SQL {
  let expr = sql`${column}`;
  for (const [i, key] of path.entries()) {
    expr = i === path.length - 1 ? sql`${expr} ->> ${key}` : sql`${expr} -> ${key}`;
  }
  return expr;
}

export function nowUtc(): SQL {
  return sql`(now() at time zone 'utc')`;
}

export interface UpsertClause {
  /** Columns that identify the row (a primary key or unique index). */
  target: readonly AnyColumn[];
  /** Columns to overwrite on conflict; the rest keep their stored value. */
  set: Record<string, SQL | unknown>;
}

/** `insert(...).values(...)` continuation: `ON CONFLICT (target) DO UPDATE SET ...`. */
export function upsert<TBuilder extends { onConflictDoUpdate(config: never): unknown }>(
  insert: TBuilder,
  clause: UpsertClause,
): ReturnType<TBuilder['onConflictDoUpdate']> {
  // Drizzle types `set` per table; the clause is validated by the caller's column references.
  const builder = insert as unknown as { onConflictDoUpdate(config: UpsertConfig): unknown };
  return builder.onConflictDoUpdate({
    target: [...clause.target],
    set: clause.set,
  }) as ReturnType<TBuilder['onConflictDoUpdate']>;
}

interface UpsertConfig {
  target: AnyColumn[];
  set: Record<string, unknown>;
}
