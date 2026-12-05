/**
 * `pnpm seed:demo` content (plan/14, product SPEC §23): the four invented patients land in
 * Rotary Club Sirari, visible through the API with the right smart lists; seeding twice is a no-op.
 */
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedEmrDemo } from '@mjolnir/db/seed/emr-demo';

import { startTestApp, type TestApp } from './support/app.js';
import { asOwner, call, type Agent } from './support/auth.js';

describe('EMR demo seed', () => {
  let t: TestApp;
  let owner: Agent;

  beforeAll(async () => {
    t = await startTestApp();
    owner = await asOwner(t);
  }, 300_000);

  afterAll(async () => {
    await t.close();
  });

  it('seeds the SPEC §23 patients once', async () => {
    const record = await t.data.tenants.resolve({ slug: 'admin' });
    if (!record) throw new Error('admin tenant missing');
    const db = await t.data.tenants.routerFor(record);
    const log = pino({ level: 'silent' });
    expect(await seedEmrDemo(db.write, log)).toBe(true);
    expect(await seedEmrDemo(db.write, log)).toBe(false);

    const all = (await call(t, owner, { url: '/v1/patients' })).json() as {
      items: { displayName: string }[];
    };
    expect(all.items).toHaveLength(4);
    const onHold = (await call(t, owner, { url: '/v1/patients?list=on_hold' })).json() as {
      items: { displayName: string; holdReasonCode: string }[];
    };
    expect(onHold.items.map((p) => p.holdReasonCode)).toEqual(['E44.0']);
    const outOfTown = (await call(t, owner, { url: '/v1/patients?list=out_of_town' })).json() as {
      items: unknown[];
    };
    expect(outOfTown.items).toHaveLength(2);
    const rounds = (await call(t, owner, { url: '/v1/rounds' })).json() as {
      candidateCount: number;
    }[];
    expect(rounds[0]?.candidateCount).toBe(2);
  });
});
