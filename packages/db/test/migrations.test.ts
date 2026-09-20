import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { envKeyProvider } from '@mjolnir/crypto';

import {
  REQUIRED_SYSTEM_SCHEMA_VERSION,
  REQUIRED_TENANT_SCHEMA_VERSION,
  migrateSystem,
  migrateTenants,
  migrationStatus,
} from '../src/migrate/index.js';
import {
  silentLog,
  startTestPostgres,
  testDbConfig,
  type TestPostgres,
} from '../src/testing/postgres.js';

const TENANT_TABLES = [
  'users',
  'roles',
  'role_permissions',
  'user_roles',
  'invitations',
  'password_resets',
  'api_keys',
  'mfa_methods',
  'mfa_challenges',
  'mfa_recovery_codes',
  'settings',
  'audit_log',
  'files',
  'email_log',
];
const PLATFORM_TABLES = [
  'tenants',
  'tenant_migration_runs',
  'sessions',
  'auth_attempts',
  'impersonation_sessions',
  'encryption_keys',
  'cache_entries',
  'rate_limits',
  'locks',
  'events',
];

let server: TestPostgres;

beforeAll(async () => {
  server = await startTestPostgres();
}, 120_000);

afterAll(async () => {
  await server.stop();
});

async function tableNames(url: string): Promise<string[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const result = await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by 1",
    );
    return result.rows.map((row) => row.table_name);
  } finally {
    await client.end();
  }
}

describe('migrations (spec §8)', () => {
  it('brings a fresh database to the required versions and is a no-op afterwards', async () => {
    const url = await server.createDatabase();
    const config = testDbConfig(url);

    const first = await migrateSystem({ config, log: silentLog });
    expect(first.tenant.version).toBe(REQUIRED_TENANT_SCHEMA_VERSION);
    expect(first.system.version).toBe(REQUIRED_SYSTEM_SCHEMA_VERSION);
    expect(first.tenant.applied.length).toBeGreaterThan(0);

    const tables = await tableNames(url);
    for (const table of [...TENANT_TABLES, ...PLATFORM_TABLES]) expect(tables).toContain(table);
    expect(tables).toContain('schema_migrations');

    const second = await migrateSystem({ config, log: silentLog });
    expect(second.tenant.applied).toEqual([]);
    expect(second.system.applied).toEqual([]);

    const status = await migrationStatus({ config, log: silentLog });
    expect(status.system).toEqual({
      tenant: REQUIRED_TENANT_SCHEMA_VERSION,
      system: REQUIRED_SYSTEM_SCHEMA_VERSION,
    });
  });

  it('serializes concurrent runs through the migration lock', async () => {
    const url = await server.createDatabase();
    const config = testDbConfig(url);
    const runs = await Promise.all([
      migrateSystem({ config, log: silentLog }),
      migrateSystem({ config, log: silentLog }),
      migrateSystem({ config, log: silentLog }),
    ]);
    const applied = runs.map((run) => run.tenant.applied.length + run.system.applied.length);
    // Exactly one runner applied everything; the others found nothing pending.
    expect(applied.filter((n) => n > 0)).toHaveLength(1);
    expect(runs.every((run) => run.tenant.version === REQUIRED_TENANT_SCHEMA_VERSION)).toBe(true);
  });

  it('migrate:tenants does nothing in single mode', async () => {
    const url = await server.createDatabase();
    const config = testDbConfig(url);
    const keys = envKeyProvider(new Map([['k1', Buffer.alloc(32, 1).toString('base64')]]), 'k1');
    expect(await migrateTenants({ config, log: silentLog, keys })).toEqual([]);
  });
});
