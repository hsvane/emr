import { count } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { envKeyProvider } from '@mjolnir/crypto';
import { SEEDED_ROLES } from '@mjolnir/schemas';

import { createSystemPools } from '../src/client.js';
import { migrateSystem } from '../src/migrate/index.js';
import { tenants } from '../src/schema/platform/tenants.js';
import { rolePermissions, roles, users } from '../src/schema/tenant/index.js';
import { seedSystem } from '../src/seed/index.js';
import { decryptDbUrls, findSystemTenant } from '../src/tenant/registry.js';
import {
  silentLog,
  startTestPostgres,
  testDbConfig,
  type TestPostgres,
} from '../src/testing/postgres.js';

let server: TestPostgres;
const keys = envKeyProvider(new Map([['k1', Buffer.alloc(32, 7).toString('base64')]]), 'k1');

beforeAll(async () => {
  server = await startTestPostgres();
}, 120_000);

afterAll(async () => {
  await server.stop();
});

describe('seed (spec §5.5 step 11)', () => {
  it('creates the system tenant, roles, settings and first owner once', async () => {
    const url = await server.createDatabase();
    const config = testDbConfig(url);
    await migrateSystem({ config, log: silentLog });

    const first = await seedSystem({ config, keys, log: silentLog });
    expect(first.ownerCreated).toEqual({
      email: 'owner@example.test',
      password: expect.stringMatching(/^[A-Za-z0-9_-]{20,}$/),
    });
    expect(first.rolesCreated).toEqual(SEEDED_ROLES.map((role) => role.key));
    expect(first.settingsCreated.length).toBeGreaterThan(0);

    const second = await seedSystem({ config, keys, log: silentLog });
    expect(second.ownerCreated).toBeNull();
    expect(second.rolesCreated).toEqual([]);
    expect(second.settingsCreated).toEqual([]);
    expect(second.tenantId).toBe(first.tenantId);

    const pools = createSystemPools({ config, service: 'test', log: silentLog });
    try {
      const db = pools.primary.db;
      const system = await findSystemTenant(db);
      expect(system?.slug).toBe('admin');
      expect(system?.dbMode).toBe('managed');
      expect(decryptDbUrls(keys, system!)?.url).toBe(url);
      expect((await db.select({ n: count() }).from(tenants))[0]?.n).toBe(1);
      expect((await db.select({ n: count() }).from(roles))[0]?.n).toBe(SEEDED_ROLES.length);
      expect((await db.select({ n: count() }).from(users))[0]?.n).toBe(1);
      const permissionRows = (await db.select({ n: count() }).from(rolePermissions))[0]?.n;
      expect(permissionRows).toBe(
        SEEDED_ROLES.reduce((total, role) => total + role.permissions.length, 0),
      );
    } finally {
      await pools.primary.close();
    }
  });
});
