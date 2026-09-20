import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { envKeyProvider } from '@mjolnir/crypto';

import { createSystemPools } from '../src/client.js';
import { newId } from '../src/ids.js';
import { migrateSystem, REQUIRED_TENANT_SCHEMA_VERSION } from '../src/migrate/index.js';
import { createDbRouter, type DbRouter } from '../src/router/index.js';
import { tenants } from '../src/schema/platform/tenants.js';
import { seedSystem } from '../src/seed/index.js';
import { createTenantDbManager, TenantUnavailableError } from '../src/tenant/manager.js';
import { encryptDbUrl } from '../src/tenant/registry.js';
import {
  silentLog,
  startTestPostgres,
  testDbConfig,
  type TestPostgres,
} from '../src/testing/postgres.js';

let server: TestPostgres;
let system: DbRouter;
const keys = envKeyProvider(new Map([['k1', Buffer.alloc(32, 9).toString('base64')]]), 'k1');
const tenantIds = { a: newId(), b: newId(), c: newId(), suspended: newId(), behind: newId() };
let config: ReturnType<typeof testDbConfig>;

beforeAll(async () => {
  server = await startTestPostgres();
  const systemUrl = await server.createDatabase('system');
  config = testDbConfig(systemUrl, { TENANCY_MODE: 'multi', TENANCY_MAX_TENANT_POOLS: 2 });
  await migrateSystem({ config, log: silentLog });
  await seedSystem({ config, keys, log: silentLog });
  system = createDbRouter({
    ...createSystemPools({ config, service: 'test', log: silentLog }),
    log: silentLog,
    recheckIntervalMs: 0,
  });

  const row = (
    id: string,
    slug: string,
    url: string,
    extra: Partial<typeof tenants.$inferInsert>,
  ) => ({
    id,
    slug,
    name: slug,
    status: 'active' as const,
    dbMode: 'managed' as const,
    dbUrlEnc: encryptDbUrl(keys, id, url),
    dbReadonlyUrlEnc: null,
    schemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    defaultLocale: 'en',
    isSystem: false,
    ...extra,
  });
  const urls: Record<string, string> = {};
  for (const slug of ['a', 'b', 'c']) urls[slug] = await server.createDatabase(`tenant_${slug}`);
  await system.write.insert(tenants).values([
    row(tenantIds.a, 'a', urls.a!, {}),
    row(tenantIds.b, 'b', urls.b!, {}),
    row(tenantIds.c, 'c', urls.c!, {}),
    row(tenantIds.suspended, 'suspended', urls.a!, { status: 'suspended' }),
    row(tenantIds.behind, 'behind', urls.a!, {
      schemaVersion: REQUIRED_TENANT_SCHEMA_VERSION - 1,
    }),
  ]);
}, 120_000);

afterAll(async () => {
  await system.close();
  await server.stop();
});

function manager(mode: 'single' | 'multi') {
  return createTenantDbManager({
    system,
    config: { ...config, TENANCY_MODE: mode },
    keys,
    log: silentLog,
    requiredSchemaVersion: REQUIRED_TENANT_SCHEMA_VERSION,
    service: 'test',
    cacheTtlMs: 0,
  });
}

async function currentDatabase(router: DbRouter): Promise<string> {
  const result = await router.read.execute(sql`select current_database() as name`);
  return (result.rows[0] as { name: string }).name;
}

describe('TenantDbManager (spec §7.4, §6.3)', () => {
  it('opens a pool per tenant and evicts the least recently used beyond the cap', async () => {
    const m = manager('multi');
    const a = (await m.resolve({ slug: 'a' }))!;
    const b = (await m.resolve({ id: tenantIds.b }))!;
    const c = (await m.resolve({ slug: 'c' }))!;
    expect(a.slug).toBe('a');
    expect(await currentDatabase(await m.routerFor(a))).toBe('tenant_a');
    expect(await currentDatabase(await m.routerFor(b))).toBe('tenant_b');
    expect(m.openPools()).toEqual([tenantIds.a, tenantIds.b]);
    // Touch `a` so that `b` becomes the oldest.
    await m.routerFor(a);
    expect(await currentDatabase(await m.routerFor(c))).toBe('tenant_c');
    expect(m.openPools()).toEqual([tenantIds.a, tenantIds.c]);
    await m.invalidate(tenantIds.a, { closePool: true });
    expect(m.openPools()).toEqual([tenantIds.c]);
  });

  it('routes the system tenant to the system router in every mode', async () => {
    for (const mode of ['single', 'multi'] as const) {
      const m = manager(mode);
      const tenant = await m.systemTenant();
      expect(tenant.slug).toBe('admin');
      expect(tenant.isSystem).toBe(true);
      expect(await m.routerFor(tenant)).toBe(system);
    }
  });

  it('serves every tenant from the system router in single mode', async () => {
    const m = manager('single');
    const a = (await m.resolve({ slug: 'a' }))!;
    expect(await m.routerFor(a)).toBe(system);
    expect(m.openPools()).toEqual([]);
  });

  it('gates suspended and schema-behind tenants and unknown slugs', async () => {
    const m = manager('multi');
    expect(await m.resolve({ slug: 'nope' })).toBeNull();
    const suspended = (await m.resolve({ slug: 'suspended' }))!;
    expect(() => m.gate(suspended)).toThrow(TenantUnavailableError);
    try {
      m.gate(suspended);
    } catch (err) {
      expect((err as TenantUnavailableError).reason).toBe('suspended');
    }
    const behind = (await m.resolve({ slug: 'behind' }))!;
    try {
      m.gate(behind);
      expect.unreachable();
    } catch (err) {
      expect((err as TenantUnavailableError).reason).toBe('schema_behind');
    }
    const active = (await m.resolve({ slug: 'a' }))!;
    expect(() => m.gate(active)).not.toThrow();
  });
});
