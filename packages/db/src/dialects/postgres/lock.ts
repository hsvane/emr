/**
 * Migration lock and executor for Postgres (spec §8.3). `pg_advisory_lock` is session-scoped,
 * so the whole run happens on one dedicated connection; concurrent deploys queue behind it.
 */
import pg from 'pg';

import type { MigrationExecutor } from '../../migrate/executor.js';

const LOCK_TIMEOUT_MS = 10 * 60_000;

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
  const client = new pg.Client({
    connectionString: options.url,
    ssl: options.ssl ? { rejectUnauthorized: true } : false,
    application_name: `mjolnir-${options.service}-migrate`,
    // Migrations may legitimately run long; the wait for the lock itself is bounded below.
    statement_timeout: 0,
  });
  await client.connect();
  try {
    await client.query(`set lock_timeout = ${LOCK_TIMEOUT_MS}`);
    await client.query('select pg_advisory_lock(hashtext($1))', [options.name]);
    try {
      return await fn(pgExecutor(client));
    } finally {
      await client.query('select pg_advisory_unlock(hashtext($1))', [options.name]);
    }
  } finally {
    await client.end();
  }
}

function pgExecutor(client: pg.Client): MigrationExecutor {
  return {
    async exec(sql, params = []) {
      await client.query(sql, [...params]);
    },
    async query<T>(sql: string, params: readonly unknown[] = []) {
      const result = await client.query(sql, [...params]);
      return result.rows as T[];
    },
    async transaction(work) {
      await client.query('begin');
      try {
        const result = await work();
        await client.query('commit');
        return result;
      } catch (err) {
        await client.query('rollback');
        throw err;
      }
    },
    bootstrapSql: [
      `create table if not exists schema_migrations (
        group_name varchar(32) not null,
        idx integer not null,
        tag varchar(200) not null,
        applied_at timestamp(3) with time zone not null default now(),
        primary key (group_name, idx)
      )`,
    ],
  };
}
