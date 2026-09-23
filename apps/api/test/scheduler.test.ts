/**
 * Scheduler (spec §12.6): `reconcile` aligns `cron_schedules` with the code, a tick enqueues
 * due platform crons once and fans due tenant crons out to every active tenant, honours the
 * tenant layer (exclusions, custom schedules, routines), catches up once after downtime, and
 * runs under a lock so two workers never double-enqueue.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { cronSchedules } from '@mjolnir/db/schema/platform';
import { cronOverrides, cronRuns, scheduledTasks, tasks } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { type Agent, asOwner, call } from './support/auth.js';
import {
  SCHEDULER_LOCK,
  createScheduler,
  recomputeForward,
  type Scheduler,
} from '../src/jobs/scheduler.js';
import { CRON_JOB, TASK_JOB } from '../src/lib/jobs-registry.js';

describe('scheduler', () => {
  let t: TestApp;
  let acme: Agent;
  let scheduler: Scheduler;
  // The clock starts ahead of the real one so that rows the API computes with `new Date()`
  // (override and routine `nextRunAt`) are already due when the scheduler looks at them.
  let clock = new Date('2027-01-04T00:00:00.000Z'); // a Monday

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'frozen', status: 'suspended' }],
    });
    acme = await asOwner(t, 'acme');
    scheduler = createScheduler({
      services: t.runtime.services,
      runtime: t.runtime,
      now: () => clock,
    });
    // Jobs stay queued so the tests inspect what a tick handed to the queue.
    t.queue.hold = true;
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  const tenantId = (slug: string) => {
    const id = t.tenantIds[slug];
    if (!id) throw new Error(`no tenant ${slug}`);
    return id;
  };
  const acmeDb = async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme not found');
    return (await t.data.tenants.routerFor(tenant)).forRequest();
  };
  const crons = (name = CRON_JOB) => t.queue.pending().filter((job) => job.name === name);
  const keysFor = (slug: string) =>
    crons()
      .filter((job) => job.tenantId === tenantId(slug))
      .map((job) => job.payload.key as string)
      .sort();
  const clearPending = async () => {
    for (const job of t.queue.pending()) await t.queue.cancel(job.id);
  };

  it('reconcile creates a row per registered cron and orphans the unknown ones', async () => {
    await t.data.system.write.insert(cronSchedules).values({
      key: 'legacy.cron',
      scope: 'tenant',
      timezone: 'UTC',
      updatedAt: clock,
    });
    await scheduler.reconcile();
    const rows = await t.data.system.read.select().from(cronSchedules);
    const byKey = new Map(rows.map((row) => [row.key, row]));
    for (const definition of t.runtime.services.registry.crons.values()) {
      const row = byKey.get(definition.key);
      expect(row, definition.key).toBeDefined();
      expect(row?.scope).toBe(definition.scope);
      expect(row?.orphaned).toBe(false);
      expect(row?.nextRunAt?.getTime()).toBeGreaterThan(clock.getTime());
    }
    expect(byKey.get('legacy.cron')?.orphaned).toBe(true);
    // Reconcile is idempotent.
    await scheduler.reconcile();
    expect((await t.data.system.read.select().from(cronSchedules)).length).toBe(rows.length);
  });

  it('a tick enqueues due platform crons once and fans tenant crons out to active tenants', async () => {
    clock = new Date('2027-01-05T05:00:00.000Z');
    const result = await scheduler.tick();
    expect(result).toBeDefined();
    expect(result?.enqueued).toBeGreaterThan(0);
    // Two active tenants (system + acme); the suspended one is skipped.
    expect(result?.tenants).toBe(2);

    const system = await t.data.tenants.systemTenant();
    const systemJobs = crons().filter((job) => job.tenantId === system.id);
    const platformKeys = systemJobs
      .map((job) => job.payload.key as string)
      .filter((key) => t.runtime.services.registry.cron(key)?.scope === 'platform')
      .sort();
    expect(platformKeys).toEqual([
      'cache.cleanup',
      'sessions.cleanup',
      'tenant.schema_check',
      'tenants.maintenance',
    ]);
    expect(new Set(platformKeys).size).toBe(platformKeys.length);

    // Daily tenant crons are due at 05:00; the weekly one (Sunday) is not. The publishing
    // crons (every minute and every six hours) are due on any tick after a jump.
    expect(keysFor('acme')).toEqual([
      'ai.history_cleanup',
      'audit.retention',
      'channels.token_check',
      'files.purge',
      'jobs.history_cleanup',
      'publishing.insights',
      'publishing.scheduler',
    ]);
    expect(keysFor('frozen')).toEqual([]);
    for (const job of crons()) {
      expect(job.payload.origin).toBe('schedule');
      expect(job.actor).toEqual({ actorType: 'system' });
    }
    // A second tick at the same time enqueues nothing more.
    const again = await scheduler.tick();
    expect(again?.enqueued).toBe(0);
  });

  it('catches up once after downtime and advances next_run_at from now', async () => {
    await clearPending();
    clock = new Date('2027-01-09T05:00:00.000Z'); // the 6th, 7th, 8th and 9th were missed
    const result = await scheduler.tick();
    expect(result?.enqueued).toBeGreaterThan(0);
    const purge = crons().filter(
      (job) => job.tenantId === tenantId('acme') && job.payload.key === 'files.purge',
    );
    expect(purge).toHaveLength(1);
    expect(purge[0]?.payload.scheduledFor).toBe('2027-01-06T03:30:00.000Z');
    const [row] = await t.data.system.read
      .select()
      .from(cronSchedules)
      .where(eq(cronSchedules.key, 'files.purge'));
    expect(row?.nextRunAt?.toISOString()).toBe('2027-01-10T03:30:00.000Z');
  });

  it('runs the enqueued crons on the right tenant and records cron_runs', async () => {
    await clearPending();
    clock = new Date('2027-01-10T05:00:00.000Z');
    await scheduler.tick();
    t.queue.hold = false;
    try {
      await t.queue.drain();
    } finally {
      t.queue.hold = true;
    }
    const db = await acmeDb();
    const runs = await db.read
      .select({ key: cronRuns.key, origin: cronRuns.origin, status: cronRuns.status })
      .from(cronRuns)
      .where(eq(cronRuns.origin, 'schedule'));
    const keys = new Set(runs.map((run) => run.key));
    expect(keys.has('files.purge')).toBe(true);
    expect(keys.has('email_log.cleanup')).toBe(true); // Sunday
    expect(runs.every((run) => run.status === 'succeeded')).toBe(true);
  });

  it('honours tenant exclusions and custom schedules', async () => {
    await clearPending();
    const off = await call(t, acme, {
      method: 'PUT',
      url: '/v1/crons/files.purge',
      payload: { enabled: false, schedule: '30 3 * * *' },
    });
    expect(off.statusCode).toBe(200);
    const custom = await call(t, acme, {
      method: 'PUT',
      url: '/v1/crons/audit.retention',
      payload: { enabled: true, schedule: '0 11 * * *', timezone: 'UTC' },
    });
    expect(custom.statusCode).toBe(200);

    clock = new Date('2027-01-11T05:00:00.000Z');
    await scheduler.tick();
    // The fan-out skips both; the custom schedule (computed by the API from the real clock,
    // which is behind ours) is already due, so it runs once on its own slot.
    expect(keysFor('acme')).toEqual([
      'ai.history_cleanup',
      'audit.retention',
      'channels.token_check',
      'jobs.history_cleanup',
      'publishing.insights',
      'publishing.scheduler',
    ]);
    const db = await acmeDb();
    const [override] = await db.read
      .select()
      .from(cronOverrides)
      .where(eq(cronOverrides.key, 'audit.retention'));
    expect(override?.nextRunAt?.toISOString()).toBe('2027-01-11T11:00:00.000Z');

    await clearPending();
    clock = new Date('2027-01-11T11:30:00.000Z');
    await scheduler.tick();
    expect(keysFor('acme')).toEqual([
      'audit.retention',
      'publishing.insights',
      'publishing.scheduler',
    ]);
    expect(
      crons().find(
        (job) => job.tenantId === tenantId('acme') && job.payload.key === 'audit.retention',
      )?.payload.scheduledFor,
    ).toBe('2027-01-11T11:00:00.000Z');
    // The system tenant keeps the code schedule (03:00), which already ran today.
    expect(keysFor('admin')).not.toContain('audit.retention');
  });

  it('runs due routines with origin schedule and rolls their next run forward', async () => {
    await clearPending();
    const created = await call(t, acme, {
      method: 'POST',
      url: '/v1/scheduled-tasks',
      payload: {
        name: 'Nightly export',
        taskKey: 'audit.export',
        params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
        schedule: '0 6 * * *',
      },
    });
    expect(created.statusCode).toBe(201);
    const routine = created.json() as { id: string };

    clock = new Date('2027-01-12T06:30:00.000Z');
    const result = await scheduler.tick();
    expect(result?.opened).toBeGreaterThan(0);
    const runs = crons(TASK_JOB).filter((job) => job.tenantId === tenantId('acme'));
    expect(runs).toHaveLength(1);
    const db = await acmeDb();
    const [task] = await db.read.select().from(tasks).where(eq(tasks.scheduledTaskId, routine.id));
    expect(task).toMatchObject({ origin: 'schedule', status: 'queued', taskKey: 'audit.export' });
    const [row] = await db.read
      .select()
      .from(scheduledTasks)
      .where(eq(scheduledTasks.id, routine.id));
    expect(row?.lastStatus).toBe('queued');
    expect(row?.nextRunAt?.toISOString()).toBe('2027-01-13T06:00:00.000Z');

    // Same tick again: nothing new.
    await scheduler.tick();
    expect(crons(TASK_JOB).filter((job) => job.tenantId === tenantId('acme'))).toHaveLength(1);
  });

  it('skips the tick while another process holds the lock', async () => {
    const inner = await t.stores.locks.withLock(SCHEDULER_LOCK, 10_000, () => scheduler.tick());
    expect(inner).toBeUndefined();
    // Released: the next tick runs. The clock has not moved since the previous tick, so even
    // the every-minute publishing scheduler is not due and nothing is enqueued.
    expect(await scheduler.tick()).toMatchObject({ enqueued: 0 });
  });

  it('recomputeForward moves every tenant-owned next run past the given time', async () => {
    const db = await acmeDb();
    const later = new Date('2027-03-01T00:00:00.000Z');
    await recomputeForward(db.write, later);
    for (const override of await db.read.select().from(cronOverrides)) {
      if (!override.schedule || !override.enabled) continue;
      expect(override.nextRunAt?.getTime()).toBeGreaterThan(later.getTime());
    }
    for (const routine of await db.read.select().from(scheduledTasks)) {
      if (!routine.enabled) continue;
      expect(routine.nextRunAt?.getTime()).toBeGreaterThan(later.getTime());
    }
  });
});
