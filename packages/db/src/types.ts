import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { Logger } from 'pino';

/**
 * A Drizzle handle repositories query through: either a pool-backed database or the
 * transaction handle passed to `transaction(fn)`. Stage 10 widens this to the MariaDB driver.
 */
export type Db = PgDatabase<NodePgQueryResultHKT, Record<string, never>>;

/** Emitted for every statement by every pool (spec §7.2); consumed by `perf.ts` in the API. */
export interface QueryEvent {
  /** Statement text as sent to the driver, parameters excluded. */
  sql: string;
  durationMs: number;
  /** Pool name, e.g. `system`, `system-replica`, `tenant:<id>`. */
  pool: string;
  /** Rows returned or affected; `null` when the driver does not report it or the query failed. */
  rows: number | null;
  error?: unknown;
}

export type OnQuery = (event: QueryEvent) => void;

export interface PoolHealth {
  status: 'ok' | 'fail';
  latencyMs: number;
  detail?: string;
}

/** A driver pool wrapped with its Drizzle handle (spec §7.2). */
export interface DbPool {
  readonly name: string;
  readonly db: Db;
  /** Round-trip of `select 1`; never throws. */
  ping(): Promise<PoolHealth>;
  /** Registers a statement listener; returns the unsubscribe function. */
  subscribe(listener: OnQuery): () => void;
  /** Waits for checked-out connections to be released, then closes every connection. */
  close(): Promise<void>;
}

export interface PoolOptions {
  name: string;
  url: string;
  min: number;
  max: number;
  ssl: boolean;
  /** `mjolnir-<service>` becomes the driver's `application_name`. */
  service: string;
  /** `DB_LOG_QUERIES`: log every statement at `debug` with parameters redacted. */
  logQueries: boolean;
  log: Logger;
  onQuery?: OnQuery;
}
