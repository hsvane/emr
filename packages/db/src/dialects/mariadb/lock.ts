/**
 * Migration lock and executor for MariaDB (spec §8.3). This mirrors the Postgres version
 * which uses `pg_advisory_lock`. MariaDB uses GET_LOCK/RELEASE_LOCK which are named locks
 * that serialize migrations by name across the cluster (if using Galera or similar).
 *
 * GET_LOCK(name, timeout) acquires a lock; RELEASE_LOCK(name) releases it.
 * Both are session-scoped, so we keep a connection open for the whole migration run.
 */
import mysql from 'mysql2/promise';

import type { MigrationExecutor } from '../../migrate/executor.js';

const LOCK_TIMEOUT_SECONDS = 10 * 60; // 10 minutes

export interface LockOptions {
  url: string;
  ssl: boolean;
  /** Runners sharing a name serialize; use the migration group. */
  name: string;
  service: string;
}

export async function withMigrationLock<T>(
  options: LockOptions,
  fn: (executor: MigrationExecutor) => Promise<T>,
): Promise<T> {
  // Parse DSN to extract connection parameters
  const url = new URL(options.url);
  const host = url.hostname;
  const port = url.port ? parseInt(url.port, 10) : 3306;
  const user = decodeURIComponent(url.username || 'root');
  const password = decodeURIComponent(url.password || '');
  const database = url.pathname.slice(1) || '';

  const connection = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database,
    timezone: 'Z',
  });

  try {
    // Acquire the lock; wait up to LOCK_TIMEOUT_SECONDS
    const lockResult = await connection.query<mysql.RowDataPacket[]>(
      'SELECT GET_LOCK(?, ?) as acquired',
      [options.name, LOCK_TIMEOUT_SECONDS],
    );
    const lockRows = lockResult[0] as unknown as { acquired: number | null }[];
    const acquired = lockRows[0]?.acquired;
    if (acquired === 0) {
      throw new Error(
        `failed to acquire migration lock "${options.name}" within ${LOCK_TIMEOUT_SECONDS}s`,
      );
    }
    if (acquired === null) {
      throw new Error(`GET_LOCK failed for migration lock "${options.name}"`);
    }

    try {
      return await fn(mysqlExecutor(connection));
    } finally {
      // Release the lock (result 1 = success, 0 = lock didn't exist, null = error)
      await connection.query('SELECT RELEASE_LOCK(?)', [options.name]);
    }
  } finally {
    await connection.end();
  }
}

// The migration runner (`migrate/runner.ts`) is dialect-agnostic and writes its raw SQL with
// Postgres-style `$1, $2, ...` placeholders; mysql2 only understands `?`. Both drivers receive
// the same statements, so translate here rather than adding dialect branches to the runner.
function toMysqlPlaceholders(sqlText: string): string {
  return sqlText.replace(/\$\d+/g, '?');
}

function mysqlExecutor(connection: mysql.Connection): MigrationExecutor {
  return {
    async exec(sql, params = []) {
      await connection.query(toMysqlPlaceholders(sql), params as unknown[]);
    },
    async query<T>(sql: string, params: readonly unknown[] = []) {
      const [rows] = await connection.query(toMysqlPlaceholders(sql), Array.from(params));
      return rows as T[];
    },
    async transaction(work) {
      await connection.query('START TRANSACTION');
      try {
        const result = await work();
        await connection.query('COMMIT');
        return result;
      } catch (err) {
        await connection.query('ROLLBACK');
        throw err;
      }
    },
    bootstrapSql: [
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        group_name VARCHAR(32) NOT NULL,
        idx INT NOT NULL,
        tag VARCHAR(200) NOT NULL,
        applied_at DATETIME(3) NOT NULL DEFAULT UTC_TIMESTAMP(3),
        PRIMARY KEY (group_name, idx)
      )`,
    ],
  };
}
