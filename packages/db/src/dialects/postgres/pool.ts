/**
 * Postgres pool factory (spec §7.2). Every connection's `query` is wrapped once, on `connect`,
 * so drizzle's calls through the pool and through checked-out clients are timed alike.
 */
import { performance } from 'node:perf_hooks';

import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import type { DbPool, OnQuery, PoolOptions, QueryEvent } from '../../types.js';

const STATEMENT_TIMEOUT_MS = 30_000;

/** Connection-level failures (as opposed to statement errors) that mark a replica degraded. */
export function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') {
    return error instanceof Error && /terminat|ECONNRESET|timeout/i.test(error.message);
  }
  // Node socket errors, plus SQLSTATE classes 08 (connection exception) and 57 (operator
  // intervention: admin shutdown, cannot connect now).
  return /^E[A-Z]+$/.test(code) || code.startsWith('08') || code.startsWith('57');
}

type QueryArgs = [query: string | { text: string; values?: unknown[] }, ...rest: unknown[]];

function statementText(args: QueryArgs): string {
  const [query] = args;
  return typeof query === 'string' ? query : query.text;
}

function parameterCount(args: QueryArgs): number {
  const [query, values] = args;
  if (typeof query !== 'string') return query.values?.length ?? 0;
  return Array.isArray(values) ? values.length : 0;
}

export function createPgPool(options: PoolOptions): DbPool {
  const log = options.log.child({ pool: options.name });
  const listeners = new Set<OnQuery>();
  if (options.onQuery) listeners.add(options.onQuery);
  const pool = new pg.Pool({
    connectionString: options.url,
    min: options.min,
    max: options.max,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    statement_timeout: STATEMENT_TIMEOUT_MS,
    application_name: `mjolnir-${options.service}`,
  });

  pool.on('error', (err) => {
    // An idle connection dropped (server restart, network); the pool replaces it on demand.
    log.warn({ err }, 'idle database connection failed');
  });

  pool.on('connect', (client) => {
    const original = client.query.bind(client) as (...args: QueryArgs) => unknown;
    const timed = (...args: QueryArgs): unknown => {
      const start = performance.now();
      const finish = (rows: number | null, error?: unknown) => {
        const event: QueryEvent = {
          sql: statementText(args),
          durationMs: performance.now() - start,
          pool: options.name,
          rows,
        };
        if (error !== undefined) event.error = error;
        if (options.logQueries) {
          log.debug(
            { sql: event.sql, params: parameterCount(args), durationMs: event.durationMs },
            'query',
          );
        }
        for (const listener of listeners) listener(event);
      };
      // `pg.Pool.query` calls the client in callback style, drizzle transactions in promise style.
      const last = args[args.length - 1];
      if (typeof last === 'function') {
        const callback = last as (err: unknown, value?: unknown) => void;
        args[args.length - 1] = (err: unknown, value?: unknown) => {
          if (err !== undefined && err !== null) finish(null, err);
          else finish((value as { rowCount?: number | null } | null)?.rowCount ?? null);
          callback(err, value);
        };
        return original(...args);
      }
      const result = original(...args);
      if (result instanceof Promise) {
        return result.then(
          (value: unknown) => {
            const rowCount = (value as { rowCount?: number | null } | null)?.rowCount ?? null;
            finish(rowCount);
            return value;
          },
          (error: unknown) => {
            finish(null, error);
            throw error;
          },
        );
      }
      return result;
    };
    (client as { query: unknown }).query = timed;
  });

  const db = drizzle(pool);

  return {
    name: options.name,
    db,
    async ping() {
      const start = performance.now();
      try {
        await pool.query('select 1');
        return { status: 'ok', latencyMs: performance.now() - start };
      } catch (err) {
        return {
          status: 'fail',
          latencyMs: performance.now() - start,
          detail: err instanceof Error ? err.message : String(err),
        };
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async close() {
      await pool.end();
    },
  };
}
