import { sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createSystemPools } from '../src/client.js';
import { createDbRouter, type DbRouter } from '../src/router/index.js';
import {
  silentLog,
  startTestPostgres,
  testDbConfig,
  type TestPostgres,
} from '../src/testing/postgres.js';
import type { Db, QueryEvent } from '../src/types.js';

let server: TestPostgres;
let router: DbRouter;
const events: QueryEvent[] = [];

/** Each database carries a `probe` row naming itself, so a query reveals which pool served it. */
async function prepare(url: string, name: string) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('create table probe (name text not null)');
    await client.query('insert into probe (name) values ($1)', [name]);
  } finally {
    await client.end();
  }
}

async function probe(db: Db): Promise<string> {
  const result = await db.execute(sql`select name from probe`);
  return (result.rows[0] as { name: string }).name;
}

beforeAll(async () => {
  server = await startTestPostgres();
  const primaryUrl = await server.createDatabase('primary');
  const replicaUrl = await server.createDatabase('replica');
  await prepare(primaryUrl, 'primary');
  await prepare(replicaUrl, 'replica');
  const pools = createSystemPools({
    config: testDbConfig(primaryUrl, { DB_READONLY_URL: replicaUrl }),
    service: 'test',
    log: silentLog,
    onQuery: (event) => events.push(event),
  });
  router = createDbRouter({ ...pools, log: silentLog, recheckIntervalMs: 0 });
}, 120_000);

afterAll(async () => {
  await router.close();
  await server.stop();
});

describe('DbRouter (spec §7.3)', () => {
  it('routes reads to the replica and writes to the primary', async () => {
    expect(router.replicaStatus()).toBe('ok');
    expect(await probe(router.read)).toBe('replica');
    expect(await probe(router.write)).toBe('primary');
    expect(await probe(router.primary)).toBe('primary');
  });

  it('makes a request sticky to the primary after its first write', async () => {
    const request = router.forRequest();
    expect(await probe(request.read)).toBe('replica');
    await request.write.execute(sql`insert into probe (name) values ('primary-2')`);
    expect(await probe(request.read)).toBe('primary');
    // Other requests are unaffected.
    expect(await probe(router.forRequest().read)).toBe('replica');
  });

  it('hands the open transaction to write/read/primary inside transaction()', async () => {
    const request = router.forRequest();
    await request.transaction(async (tx) => {
      expect(request.write).toBe(tx);
      expect(request.read).toBe(tx);
      expect(request.primary).toBe(tx);
      expect(router.write).toBe(tx);
      await tx.execute(sql`insert into probe (name) values ('in-tx')`);
      // A nested call becomes a savepoint on the same connection.
      await router.transaction(async (inner) => {
        const rows = (await inner.execute(sql`select count(*)::int as n from probe`)).rows;
        expect((rows[0] as { n: number }).n).toBe(3);
      });
    });
    expect(request.write).not.toBe(undefined);
  });

  it('emits a query event per statement with the pool name', () => {
    const pools = new Set(events.map((event) => event.pool));
    expect(pools).toContain('system');
    expect(pools).toContain('system-replica');
    expect(events.every((event) => event.durationMs >= 0 && typeof event.sql === 'string')).toBe(
      true,
    );
  });

  it('falls back to the primary when the replica fails its health check', async () => {
    const pools = createSystemPools({
      config: testDbConfig(server.url('primary'), {
        DB_READONLY_URL: server.url('does_not_exist'),
      }),
      service: 'test',
      log: silentLog,
    });
    const degraded = createDbRouter({ ...pools, log: silentLog, recheckIntervalMs: 0 });
    try {
      const health = await degraded.checkHealth();
      expect(health.primary.status).toBe('ok');
      expect(health.replica?.status).toBe('fail');
      expect(degraded.replicaStatus()).toBe('degraded');
      expect(await probe(degraded.read)).toBe('primary');
    } finally {
      await degraded.close();
    }
  });
});
