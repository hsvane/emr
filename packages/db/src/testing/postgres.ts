/**
 * Test support (spec §18.2), exported as `@mjolnir/db/testing` so that the API integration tests
 * share it. Embedded Postgres: one server per test file, one database per
 * `createDatabase()` call. Nothing here reads `process.env`; the binaries come from the
 * `embedded-postgres` optional dependency for the current platform.
 */
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import pino from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';

export const TEST_USER = 'postgres';
export const TEST_PASSWORD = 'postgres';

export interface TestPostgres {
  port: number;
  /** Connection string for `name` (created on demand, dropped on `stop`). */
  createDatabase(name?: string): Promise<string>;
  url(name: string): string;
  stop(): Promise<void>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export async function startTestPostgres(): Promise<TestPostgres> {
  const port = await freePort();
  const databaseDir = mkdtemp('mjolnir-pg-');
  const server = new EmbeddedPostgres({
    databaseDir,
    user: TEST_USER,
    password: TEST_PASSWORD,
    port,
    // `stop()` below removes the directory itself: the library's own removal has no retries and
    // throws EBUSY on Windows, where it force-kills the server (`taskkill /f /t`).
    persistent: true,
  });
  await server.initialise();
  await server.start();
  let counter = 0;
  const url = (name: string) =>
    `postgres://${TEST_USER}:${TEST_PASSWORD}@127.0.0.1:${port}/${name}`;
  return {
    port,
    url,
    async createDatabase(name = `db_${++counter}`) {
      const client = new pg.Client({ connectionString: url('postgres') });
      await client.connect();
      try {
        await client.query(`create database "${name}"`);
      } finally {
        await client.end();
      }
      return url(name);
    },
    async stop() {
      await server.stop();
      // Windows keeps the data files locked after the postmaster exits (EBUSY), for longer than
      // any sane retry window when the machine is busy (a full suite boots one server per file).
      // A leftover directory under the OS temp dir is harmless, so a lock that outlives the
      // retries leaves it behind instead of failing a file whose tests all passed.
      try {
        await rm(databaseDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (process.platform !== 'win32' || (code !== 'EBUSY' && code !== 'EPERM')) throw error;
      }
    },
  };
}

function mkdtemp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export const silentLog = pino({ level: 'silent' });

export type TestDbConfig = Pick<
  MjolnirConfig,
  | 'DB_DRIVER'
  | 'DB_URL'
  | 'DB_POOL_MIN'
  | 'DB_POOL_MAX'
  | 'DB_SSL'
  | 'DB_LOG_QUERIES'
  | 'DB_READONLY_URL'
  | 'DB_READONLY_POOL_MAX'
  | 'DB_TENANT_POOL_MAX'
  | 'TENANCY_MODE'
  | 'TENANCY_MAX_TENANT_POOLS'
  | 'APP_NAME'
  | 'APP_DEFAULT_LOCALE'
  | 'APP_OWNER_EMAIL'
>;

/** The subset of `MjolnirConfig` the data layer reads, pointed at a test database. */
export function testDbConfig(url: string, overrides: Partial<TestDbConfig> = {}): TestDbConfig {
  return {
    DB_DRIVER: 'postgres',
    DB_URL: url,
    DB_POOL_MIN: 0,
    DB_POOL_MAX: 4,
    DB_SSL: false,
    DB_LOG_QUERIES: false,
    DB_READONLY_URL: '',
    DB_READONLY_POOL_MAX: 2,
    DB_TENANT_POOL_MAX: 2,
    TENANCY_MODE: 'single',
    TENANCY_MAX_TENANT_POOLS: 8,
    APP_NAME: 'Cleft Care EMR test',
    APP_DEFAULT_LOCALE: 'en',
    APP_OWNER_EMAIL: 'owner@example.test',
    ...overrides,
  };
}
