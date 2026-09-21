/**
 * Test support (spec §18.2) for the MariaDB dialect, exported as `@mjolnir/db/testing/mariadb`.
 * Unlike `testing/postgres.ts` there is no embedded-server dependency available in this
 * environment: tests target a live external MariaDB instance whose admin connection string is
 * read from `TEST_MARIADB_ADMIN_URL` (test-only, never `mjolnir.config`, never hardcoded). One
 * server, one database per `createDatabase()` call, dropped on `stop()`.
 */
import mysql from 'mysql2/promise';
import pino from 'pino';

import type { MjolnirConfig } from '@mjolnir/config';

export interface TestMariadb {
  /** The admin connection string tests can hand to `DB_ADMIN_URL` (spec §6.5). */
  adminUrl: string;
  /** Connection string for `name` (created on demand, dropped on `stop`). */
  createDatabase(name?: string): Promise<string>;
  url(name: string): string;
  stop(): Promise<void>;
}

/** Throws with a clear message rather than leaving tests to fail on a missing env var. */
function requireAdminUrl(): string {
  const url = process.env.TEST_MARIADB_ADMIN_URL;
  if (!url) {
    throw new Error(
      'TEST_MARIADB_ADMIN_URL is not set; MariaDB-dialect tests need an admin connection ' +
        'string for a live server (test-only env var, never mjolnir.config).',
    );
  }
  return url;
}

export async function startTestMariadb(): Promise<TestMariadb> {
  const adminUrl = requireAdminUrl();
  const parsed = new URL(adminUrl);
  const databases: string[] = [];
  let counter = 0;

  const urlFor = (name: string) => {
    const u = new URL(adminUrl);
    u.pathname = `/${name}`;
    return u.toString();
  };

  return {
    adminUrl,
    url: urlFor,
    async createDatabase(name = `mjolnir_test_${Date.now()}_${++counter}`) {
      const connection = await mysql.createConnection({
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 3306,
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        timezone: 'Z',
      });
      try {
        await connection.query(
          `CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
        );
      } finally {
        await connection.end();
      }
      databases.push(name);
      return urlFor(name);
    },
    async stop() {
      const connection = await mysql.createConnection({
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 3306,
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        timezone: 'Z',
      });
      try {
        for (const name of databases.splice(0)) {
          await connection.query(`DROP DATABASE IF EXISTS \`${name}\``);
        }
      } finally {
        await connection.end();
      }
    },
  };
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
    DB_DRIVER: 'mariadb',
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
    APP_NAME: 'Mjolnir test',
    APP_DEFAULT_LOCALE: 'en',
    APP_OWNER_EMAIL: 'owner@example.test',
    ...overrides,
  };
}
