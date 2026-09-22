/**
 * Cross-tenant isolation suite (spec §18.3, CLAUDE.md rule 12). Two tenants, `alpha` and `beta`,
 * share one API: every manifest route is exercised from `beta` (owner session and API key) with
 * ids that exist only in `alpha`, then with a mismatched `X-Tenant`, and the suite checks that
 * `alpha`'s rows, audit log and cache/storage/job namespaces were never touched. The scheduler
 * cases at the end prove that routines, tasks and cron runs never cross tenants either.
 */
import { Type } from '@sinclair/typebox';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { auditLog } from '@mjolnir/db/schema/tenant';

import { type IsolationEntry, manifest } from './manifest.js';
import { createScheduler, type Scheduler } from '../../src/jobs/scheduler.js';
import { sessionCookieName } from '../../src/lib/cookies.js';
import {
  CRON_JOB,
  TASK_JOB,
  type TaskDefinition,
  defineTask,
} from '../../src/lib/jobs-registry.js';
import { tenantPrefix } from '../../src/lib/storage.js';
import { PLATFORM_CACHE_PREFIX, tenantCachePrefix } from '../../src/stores/cache-store.js';
import { startTestApp, type TestApp } from '../support/app.js';
import { type Agent, asOwner, bearer, call, stepUp } from '../support/auth.js';

/** What the pre-bound stores handed to the raw drivers while a phase ran. */
interface Recorded {
  cacheKeys: string[];
  storageKeys: string[];
  jobTenantIds: string[];
}

const PROBE_TASK = 'iso.probe';

describe('isolation suite', () => {
  let t: TestApp;
  let alphaOwner: Agent;
  let betaOwner: Agent;
  let betaKey: Agent;
  let alphaId: string;
  let betaId: string;
  let systemId: string;
  const probeRuns: string[] = [];
  type Spy = { mock: { calls: unknown[][] }; mockClear(): void };
  const spies: Spy[] = [];

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        META_ENABLED: true,
        META_APP_ID: 'test-app-id',
        META_APP_SECRET: 'test-app-secret',
        AI_ENABLED: true,
      },
      tenants: [{ slug: 'alpha' }, { slug: 'beta' }],
    });
    alphaId = tenantId('alpha');
    betaId = tenantId('beta');
    systemId = tenantId('admin');
    // The suite logs in and steps up far more often per minute than the auth limits allow;
    // throttling has its own tests.
    vi.spyOn(t.stores.rateLimit, 'hit').mockResolvedValue({
      allowed: true,
      remaining: 1,
      resetAt: new Date(Date.now() + 60_000),
    });
    alphaOwner = await asOwner(t, 'alpha');
    betaOwner = await asOwner(t, 'beta');
    // Every non-platform permission the beta owner holds, as an API key.
    const me = await call(t, betaOwner, { url: '/auth/me' });
    const scopes = (me.json() as { permissions: string[] }).permissions.filter(
      (permission) => !permission.startsWith('platform.'),
    );
    const beta = t.owners.beta;
    if (!beta) throw new Error('beta owner missing');
    // Re-authentication rotates the cookie: keep the stepped-up agent as the beta session.
    betaOwner = await stepUp(t, betaOwner, beta.password);
    const stepped = betaOwner;
    const created = await call(t, stepped, {
      method: 'POST',
      url: '/v1/api-keys',
      payload: { name: 'isolation', scopes },
    });
    if (created.statusCode !== 201) throw new Error(`api key: ${created.body}`);
    betaKey = bearer((created.json() as { key: string }).key, 'beta');

    // A task type that records which tenant it ran for (scheduler cases below).
    (t.runtime.services.registry.tasks as Map<string, TaskDefinition>).set(
      PROBE_TASK,
      defineTask({
        key: PROBE_TASK,
        queue: 'tasks',
        paramsSchema: Type.Object({}),
        permission: 'audit.read',
        schedulable: true,
        sideEffects: false,
        description: 'Records the tenant it ran for.',
        async run(ctx) {
          probeRuns.push(ctx.tenant.id);
          return { tenantId: ctx.tenant.id };
        },
      }),
    );

    // Recorders: the raw stores see every key after the `ctx` wrappers prefixed it.
    spies.push(
      vi.spyOn(t.stores.cache, 'get'),
      vi.spyOn(t.stores.cache, 'set'),
      vi.spyOn(t.stores.cache, 'delete'),
      vi.spyOn(t.stores.cache, 'deletePrefix'),
      vi.spyOn(t.stores.cache, 'getOrSet'),
      vi.spyOn(t.storage, 'put'),
      vi.spyOn(t.storage, 'get'),
      vi.spyOn(t.storage, 'delete'),
      vi.spyOn(t.storage, 'exists'),
      vi.spyOn(t.queue, 'enqueue'),
    );
  }, 180_000);

  afterAll(async () => {
    (t?.runtime.services.registry.tasks as Map<string, TaskDefinition> | undefined)?.delete(
      PROBE_TASK,
    );
    await t?.close();
  });

  // --- helpers ------------------------------------------------------------------------------

  function tenantId(slug: string): string {
    const id = t.tenantIds[slug];
    if (!id) throw new Error(`no tenant ${slug}`);
    return id;
  }

  function resetRecorders(): void {
    for (const spy of spies) spy.mockClear();
  }

  function recorded(): Recorded {
    const keysOf = (spy: Spy) => spy.mock.calls.map((args) => args[0] as string);
    const [get, set, del, delPrefix, getOrSet, put, sget, sdel, sexists, enqueue] = spies;
    if (
      !get ||
      !set ||
      !del ||
      !delPrefix ||
      !getOrSet ||
      !put ||
      !sget ||
      !sdel ||
      !sexists ||
      !enqueue
    ) {
      throw new Error('recorders not installed');
    }
    return {
      cacheKeys: [get, set, del, delPrefix, getOrSet].flatMap(keysOf),
      storageKeys: [put, sget, sdel, sexists].flatMap(keysOf),
      jobTenantIds: enqueue.mock.calls.map((args) => (args[1] as { tenantId: string }).tenantId),
    };
  }

  /**
   * Every recorded key belongs to `id` (or to the platform namespace, which includes the system
   * tenant's own settings such as `jobs.*`) and every job names it.
   */
  function expectNamespace(label: string, id: string, allowedJobTenants: string[] = [id]): void {
    const r = recorded();
    const tenantKeys = tenantCachePrefix(id);
    const platformSettings = `${tenantCachePrefix(systemId)}setting:`;
    for (const key of r.cacheKeys) {
      expect(
        key.startsWith(tenantKeys) ||
          key.startsWith(PLATFORM_CACHE_PREFIX) ||
          key.startsWith(platformSettings),
        `${label}: cache key ${key}`,
      ).toBe(true);
    }
    for (const key of r.storageKeys) {
      expect(key.startsWith(tenantPrefix(id)), `${label}: storage key ${key}`).toBe(true);
    }
    for (const job of r.jobTenantIds) {
      expect(allowedJobTenants, `${label}: job tenantId ${job}`).toContain(job);
    }
  }

  async function tenantDb(slug: string) {
    const record = await t.data.tenants.resolve({ slug });
    if (!record) throw new Error(`tenant ${slug} not found`);
    return (await t.data.tenants.routerFor(record)).forRequest();
  }

  async function auditCount(slug: string): Promise<number> {
    const db = await tenantDb(slug);
    const [row] = await db.read.select({ count: sql<number>`count(*)` }).from(auditLog);
    return Number(row?.count ?? 0);
  }

  function fill(url: string, params: Record<string, string> = {}): string {
    return url.replace(/:([a-zA-Z]+)/g, (_, name: string) => {
      const value = params[name];
      if (value === undefined) throw new Error(`no param ${name} for ${url}`);
      return encodeURIComponent(value);
    });
  }

  /** The list route that precedes the parameter (`/v1/roles` for `/v1/roles/:id`). */
  function listUrl(url: string): string {
    return url.slice(0, url.indexOf('/:'));
  }

  /** The resource as tenant A sees it in its list route, serialized. */
  async function snapshot(entry: IsolationEntry, params: Record<string, string>): Promise<string> {
    if (entry.snapshot) return entry.snapshot(t, 'alpha', params);
    const res = await call(t, alphaOwner, { url: `${listUrl(entry.url)}?limit=100` });
    expect(res.statusCode, `${entry.url} snapshot`).toBe(200);
    const body = res.json() as unknown[] | { items: unknown[] };
    const items = Array.isArray(body) ? body : body.items;
    const id = params.id ?? params.key;
    const item = items.find((candidate) => {
      const row = candidate as { id?: string; key?: string };
      return row.id === id || row.key === id;
    });
    expect(item, `${entry.url}: ${id} listed by tenant A`).toBeDefined();
    return JSON.stringify(item);
  }

  function betaAgents(): { label: string; agent: Agent }[] {
    return [
      { label: 'session', agent: betaOwner },
      { label: 'api key', agent: betaKey },
    ];
  }

  /** Tenant B's session cookie presented under tenant A's cookie name, with `X-Tenant: alpha`. */
  function betaCookieForAlpha(): Agent {
    const value = betaOwner.cookie.slice(betaOwner.cookie.indexOf('=') + 1);
    return { slug: 'alpha', cookie: `${sessionCookieName(t.app.cookies, 'alpha')}=${value}` };
  }

  // --- per-route cases ------------------------------------------------------------------------

  const routes = manifest.filter((entry) => entry.tenantless !== true);

  describe.each(routes.map((entry) => [`${entry.method} ${entry.url}`, entry] as const))(
    '%s',
    (_name, entry) => {
      const keyed = entry.url.includes(':key');

      it('is unreachable from tenant B with tenant A ids and leaves tenant A untouched', async () => {
        if (!entry.factory) return;
        resetRecorders();
        const fixture = await entry.factory(t, 'alpha');
        expectNamespace('factory', alphaId);
        const params = fixture.params ?? {};
        const before = await snapshot(entry, params);
        const audits = await auditCount('alpha');

        for (const { label, agent } of betaAgents()) {
          resetRecorders();
          const res = await call(t, agent, {
            method: entry.method,
            url: fill(entry.url, params),
            ...(fixture.body !== undefined ? { payload: fixture.body } : {}),
          });
          if (keyed) {
            // Settings and crons are addressed by a shared key: tenant B legitimately reaches
            // its own row, never tenant A's.
            expect(res.statusCode, `${label}: ${res.body}`).toBeLessThan(500);
          } else {
            expect([403, 404], `${label}: ${res.statusCode} ${res.body}`).toContain(res.statusCode);
          }
          expectNamespace(label, betaId);
        }

        expect(await snapshot(entry, params)).toBe(before);
        expect(await auditCount('alpha')).toBe(audits);
      });

      it('refuses a mismatched X-Tenant with 403 tenant_mismatch', async () => {
        const params = Object.fromEntries(
          [...entry.url.matchAll(/:([a-zA-Z]+)/g)].map((match) => [match[1] ?? '', 'x']),
        );
        const url = fill(entry.url, params);
        const asKey = await call(t, { ...betaKey, slug: 'alpha' }, { method: entry.method, url });
        expect(asKey.statusCode, asKey.body).toBe(403);
        expect(asKey.json().code).toBe('tenant_mismatch');
        const asSession = await call(t, betaCookieForAlpha(), { method: entry.method, url });
        expect(asSession.statusCode, asSession.body).toBe(403);
        expect(asSession.json().code).toBe('tenant_mismatch');
      });
    },
  );

  // --- scheduler ---------------------------------------------------------------------------

  describe('scheduler', () => {
    let scheduler: Scheduler;
    let clock = new Date('2027-02-01T00:00:00.000Z');
    let routineId: string;
    let taskId: string;

    beforeAll(() => {
      scheduler = createScheduler({
        services: t.runtime.services,
        runtime: t.runtime,
        now: () => clock,
      });
    });

    it('runs a routine of tenant A only with a ctx of tenant A', async () => {
      probeRuns.length = 0;
      resetRecorders();
      const created = await call(t, alphaOwner, {
        method: 'POST',
        url: '/v1/scheduled-tasks',
        payload: { name: 'Probe', taskKey: PROBE_TASK, params: {}, schedule: '0 6 * * *' },
      });
      expect(created.statusCode, created.body).toBe(201);
      routineId = (created.json() as { id: string }).id;

      // Manual run: the job executes inline on the memory queue.
      const ran = await call(t, alphaOwner, {
        method: 'POST',
        url: `/v1/scheduled-tasks/${routineId}/run`,
      });
      expect(ran.statusCode, ran.body).toBe(202);
      taskId = (ran.json() as { id: string }).id;
      expectNamespace('manual run', alphaId);

      // Scheduled run: the tick opens tenant A's routine and enqueues the task for tenant A.
      clock = new Date('2027-02-02T06:30:00.000Z');
      t.queue.hold = true;
      try {
        await scheduler.tick();
        const scheduled = t.queue
          .pending()
          .filter((job) => job.name === TASK_JOB && job.tenantId === alphaId);
        // The manifest factories left other alpha routines due as well; none belongs to beta.
        expect(scheduled.length).toBeGreaterThanOrEqual(1);
        expect(
          t.queue.pending().filter((job) => job.name === TASK_JOB && job.tenantId === betaId),
        ).toEqual([]);
        t.queue.hold = false;
        await t.queue.drain();
      } finally {
        t.queue.hold = false;
      }
      expect(probeRuns.length).toBeGreaterThanOrEqual(2);
      expect(new Set(probeRuns)).toEqual(new Set([alphaId]));
    });

    it('hides tenant A tasks and cron runs from tenant B', async () => {
      for (const { label, agent } of betaAgents()) {
        const list = await call(t, agent, { url: '/v1/tasks?limit=100' });
        expect(list.statusCode, label).toBe(200);
        const ids = (list.json() as { items: { id: string }[] }).items.map((item) => item.id);
        expect(ids, label).not.toContain(taskId);
        expect((await call(t, agent, { url: `/v1/tasks/${taskId}` })).statusCode, label).toBe(404);
        expect(
          (await call(t, agent, { url: `/v1/tasks/${taskId}/result` })).statusCode,
          label,
        ).toBe(404);
        expect(
          (await call(t, agent, { method: 'POST', url: `/v1/tasks/${taskId}/cancel` })).statusCode,
          label,
        ).toBe(404);
        expect(
          (await call(t, agent, { method: 'POST', url: `/v1/scheduled-tasks/${routineId}/run` }))
            .statusCode,
          label,
        ).toBe(404);
      }

      // A cron run of tenant A is listed by tenant A only.
      const ran = await call(t, alphaOwner, {
        method: 'POST',
        url: '/v1/crons/audit.retention/run',
      });
      expect(ran.statusCode, ran.body).toBe(202);
      const runId = (ran.json() as { id: string }).id;
      const mine = await call(t, alphaOwner, { url: '/v1/crons/audit.retention/runs' });
      expect((mine.json() as { items: { id: string }[] }).items.map((r) => r.id)).toContain(runId);
      const theirs = await call(t, betaOwner, { url: '/v1/crons/audit.retention/runs' });
      expect(theirs.statusCode).toBe(200);
      expect((theirs.json() as { items: { id: string }[] }).items.map((r) => r.id)).not.toContain(
        runId,
      );
      // The task still belongs to tenant A, untouched by the refused calls.
      const task = await call(t, alphaOwner, { url: `/v1/tasks/${taskId}` });
      expect((task.json() as { status: string }).status).toBe('succeeded');
    });

    it('POST /platform/crons/:key/run enqueues exactly the named tenant, or every active one', async () => {
      // The seeded owner holds tenant permissions only; platform keys need `platform_admin`.
      let admin = await asOwner(t, 'admin');
      const me = (await call(t, admin, { url: '/auth/me' })).json() as { user: { id: string } };
      const granted = await call(t, admin, {
        method: 'PATCH',
        url: `/v1/users/${me.user.id}`,
        payload: { roles: ['owner', 'platform_admin'] },
      });
      expect(granted.statusCode, granted.body).toBe(200);
      admin = await asOwner(t, 'admin');
      t.queue.hold = true;
      try {
        const one = await call(t, admin, {
          method: 'POST',
          url: '/platform/crons/audit.retention/run',
          payload: { tenantId: alphaId },
        });
        expect(one.statusCode, one.body).toBe(202);
        expect(one.json()).toHaveLength(1);
        const pendingOne = t.queue.pending().filter((job) => job.name === CRON_JOB);
        expect(pendingOne.map((job) => job.tenantId)).toEqual([alphaId]);
        expect(pendingOne[0]?.payload.key).toBe('audit.retention');
        for (const job of pendingOne) await t.queue.cancel(job.id);

        const all = await call(t, admin, {
          method: 'POST',
          url: '/platform/crons/audit.retention/run',
          payload: {},
        });
        expect(all.statusCode, all.body).toBe(202);
        const pendingAll = t.queue.pending().filter((job) => job.name === CRON_JOB);
        expect(pendingAll.map((job) => job.tenantId).sort()).toEqual([alphaId, betaId].sort());
        expect(all.json()).toHaveLength(2);
        for (const job of pendingAll) await t.queue.cancel(job.id);
      } finally {
        t.queue.hold = false;
      }
    });
  });
});
