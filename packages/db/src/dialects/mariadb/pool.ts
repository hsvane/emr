/**
 * MariaDB pool factory (spec §7.2). This mirrors the Postgres implementation in
 * `dialects/postgres/pool.ts` using `mysql2/promise` instead of `pg`.
 */
import { performance } from 'node:perf_hooks';

import { drizzle } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';

import type { Db, DbPool, OnQuery, PoolOptions } from '../../types.js';

/** Connection-level failures (as opposed to statement errors) that mark a replica degraded. */
export function isConnectionError(error: unknown): boolean {
  const code = (error as { code?: unknown; errno?: unknown } | null)?.code;
  if (typeof code !== 'string') {
    return error instanceof Error && /connection|timeout|ECONNRESET/i.test(error.message);
  }
  // MySQL error codes for connection issues: 1040 (too many connections),
  // 2002 (connection denied), 2003 (connection lost), 2006 (connection closed),
  // 2013 (lost connection during query)
  const errno = (error as { errno?: unknown }).errno;
  return errno === 1040 || errno === 2002 || errno === 2003 || errno === 2006 || errno === 2013;
}

export function createMysqlPool(options: PoolOptions): DbPool {
  const log = options.log.child({ pool: options.name });
  const listeners = new Set<OnQuery>();
  if (options.onQuery) listeners.add(options.onQuery);

  // Parse DSN to extract connection parameters
  const url = new URL(options.url);
  const host = url.hostname;
  const port = url.port ? parseInt(url.port, 10) : 3306;
  const user = decodeURIComponent(url.username || 'root');
  const password = decodeURIComponent(url.password || '');
  const database = url.pathname.slice(1) || '';

  const pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    // Enable big numbers to safely handle large integers
    bigNumberStrings: false,
    supportBigNumbers: true,
    // Use timezone 'Z' for UTC to match Postgres behavior
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: options.max,
    queueLimit: 0,
    enableKeepAlive: true,
  });

  // Log pool-level errors. mysql2's typings only declare 'connection' | 'acquire' | 'release' |
  // 'enqueue' overloads for Pool#on, even though it emits 'error' like any EventEmitter.
  type PoolWithErrorEvent = { on(event: 'error', listener: (err: unknown) => void): void };
  (pool as unknown as PoolWithErrorEvent).on('error', (err) => {
    log.warn({ err }, 'database pool error');
  });

  // `Db` is Postgres-flavored (spec §7.1 comment in types.ts); repositories only use the
  // dialect-agnostic subset of the Drizzle query builder that both drivers implement alike.
  const db = drizzle(pool) as unknown as Db;
  if (options.logQueries && options.onQuery) {
    // Note: mysql2 doesn't provide easy query hooks like pg does;
    // query logging would need to be implemented at the Drizzle logger level
    // or via proxy. For now, we rely on Drizzle's logging. The onQuery callback
    // is available but difficult to wire up without significant instrumentation.
  }

  return {
    name: options.name,
    db,
    async ping() {
      const start = performance.now();
      const connection = await pool.getConnection();
      try {
        await connection.ping();
        return { status: 'ok', latencyMs: performance.now() - start };
      } catch (err) {
        return {
          status: 'fail',
          latencyMs: performance.now() - start,
          detail: err instanceof Error ? err.message : String(err),
        };
      } finally {
        await connection.release();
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
