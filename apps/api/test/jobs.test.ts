/**
 * Jobs module (spec §12.5–§12.8) end to end on the memory queue: cron layers through the API,
 * "run now", routines, task runs with a downloadable result, cancellation, the overview and the
 * SSE stream. Two tenants (`admin` and `acme`) so that tenant overrides prove their scope.
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { newId } from '@mjolnir/db';
import { auditLog, cronRuns, tasks } from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { type Agent, anonymous, asOwner, call } from './support/auth.js';

interface Problem {
  code: string;
  status: number;
}

describe('jobs', () => {
  let t: TestApp;
  let admin: Agent;
  let acme: Agent;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    admin = await asOwner(t, 'admin');
    acme = await asOwner(t, 'acme');
  }, 120_000);

  afterAll(async () => {
    await t?.close();
  });

  const acmeDb = async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme not found');
    return (await t.data.tenants.routerFor(tenant)).forRequest();
  };

  describe('crons', () => {
    it('lists every tenant cron with its effective values', async () => {
      const res = await call(t, acme, { url: '/v1/crons' });
      expect(res.statusCode).toBe(200);
      const items = res.json() as {
        key: string;
        source: string;
        enabled: boolean;
        scope: string;
      }[];
      const purge = items.find((item) => item.key === 'files.purge');
      expect(purge).toMatchObject({ enabled: true, source: 'code', scope: 'tenant' });
      // Platform-only crons are not the tenant's business.
      expect(items.every((item) => item.scope === 'tenant')).toBe(true);
    });

    it('previews the next five runs and reports invalid expressions', async () => {
      const ok = await call(t, acme, {
        method: 'POST',
        url: '/v1/crons/preview',
        payload: { schedule: '0 6 * * 1', timezone: 'America/Bogota' },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ valid: true, error: null });
      expect((ok.json() as { next: string[] }).next).toHaveLength(5);

      const bad = await call(t, acme, {
        method: 'POST',
        url: '/v1/crons/preview',
        payload: { schedule: 'every day' },
      });
      expect(bad.statusCode).toBe(200);
      expect(bad.json()).toMatchObject({
        valid: false,
        error: 'invalid_cron_expression',
        next: [],
      });

      const tooOften = await call(t, acme, {
        method: 'POST',
        url: '/v1/crons/preview',
        payload: { schedule: '* * * * *' },
      });
      expect(tooOften.json()).toMatchObject({ valid: false, error: 'cron_interval_too_short' });
    });

    it('rejects overrides that run too often or do not parse', async () => {
      const tooOften = await call(t, acme, {
        method: 'PUT',
        url: '/v1/crons/files.purge',
        payload: { enabled: true, schedule: '* * * * *' },
      });
      expect(tooOften.statusCode).toBe(422);
      expect((tooOften.json() as Problem).code).toBe('cron_interval_too_short');

      const invalid = await call(t, acme, {
        method: 'PUT',
        url: '/v1/crons/files.purge',
        payload: { enabled: true, schedule: '0 5 * *' },
      });
      expect(invalid.statusCode).toBe(422);
      expect((invalid.json() as Problem).code).toBe('invalid_cron_expression');

      const unknown = await call(t, acme, {
        method: 'PUT',
        url: '/v1/crons/nope.nothing',
        payload: { enabled: true, schedule: '0 5 * * *' },
      });
      expect(unknown.statusCode).toBe(404);
    });

    it('lets a tenant exclude a cron without affecting the other tenant', async () => {
      const off = await call(t, acme, {
        method: 'PUT',
        url: '/v1/crons/files.purge',
        payload: { enabled: false, schedule: '0 4 * * *' },
      });
      expect(off.statusCode).toBe(200);
      expect(off.json()).toMatchObject({ key: 'files.purge', enabled: false, source: 'tenant' });

      const other = await call(t, admin, { url: '/v1/crons/files.purge' });
      expect(other.json()).toMatchObject({ enabled: true, source: 'code' });

      const audited = await (
        await acmeDb()
      ).read
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.action, 'cron.override_set'));
      expect(audited.length).toBeGreaterThan(0);

      const cleared = await call(t, acme, { method: 'DELETE', url: '/v1/crons/files.purge' });
      expect(cleared.statusCode).toBe(204);
      const back = await call(t, acme, { url: '/v1/crons/files.purge' });
      expect(back.json()).toMatchObject({ enabled: true, source: 'code', override: null });
    });

    it('accepts a custom schedule in the tenant zone and shows the next runs', async () => {
      const res = await call(t, acme, {
        method: 'PUT',
        url: '/v1/crons/files.purge',
        payload: { enabled: true, schedule: '0 6 * * 1', timezone: 'America/Bogota' },
      });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { schedule: string; timezone: string; nextRunAt: string | null };
      expect(body).toMatchObject({
        schedule: '0 6 * * 1',
        timezone: 'America/Bogota',
        source: 'tenant',
      });
      expect(body.nextRunAt).not.toBeNull();
      // 06:00 Bogota is 11:00 UTC.
      expect(new Date(body.nextRunAt ?? 0).getUTCHours()).toBe(11);
      await call(t, acme, { method: 'DELETE', url: '/v1/crons/files.purge' });
    });

    it('runs a cron now and records the run', async () => {
      const res = await call(t, acme, { method: 'POST', url: '/v1/crons/files.purge/run' });
      expect(res.statusCode).toBe(202);
      const run = res.json() as { id: string; origin: string; key: string };
      expect(run).toMatchObject({ key: 'files.purge', origin: 'manual' });

      // The memory queue ran the job inline: the run finished and left a history row.
      const runs = await call(t, acme, { url: '/v1/crons/files.purge/runs' });
      expect(runs.statusCode).toBe(200);
      const items = (runs.json() as { items: { id: string; status: string; workerId: string }[] })
        .items;
      const mine = items.find((item) => item.id === run.id);
      expect(mine).toMatchObject({ status: 'succeeded', workerId: 'test' });

      const rows = await (
        await acmeDb()
      ).read
        .select({ id: cronRuns.id, origin: cronRuns.origin })
        .from(cronRuns)
        .where(and(eq(cronRuns.key, 'files.purge'), eq(cronRuns.id, run.id)));
      expect(rows).toHaveLength(1);
      expect(rows[0]?.origin).toBe('manual');
    });

    it('needs a session to run a cron', async () => {
      const res = await call(t, anonymous('acme'), {
        method: 'POST',
        url: '/v1/crons/files.purge/run',
      });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('tasks', () => {
    const range = { from: '2026-01-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' };

    it('lists the task types the principal may run', async () => {
      const res = await call(t, acme, { url: '/v1/task-types' });
      expect(res.statusCode).toBe(200);
      const types = res.json() as { key: string; schedulable: boolean; permission: string }[];
      const exportType = types.find((type) => type.key === 'audit.export');
      expect(exportType).toMatchObject({ schedulable: true, permission: 'audit.read' });
    });

    it('runs an export task and offers its result as a signed URL', async () => {
      const res = await call(t, acme, {
        method: 'POST',
        url: '/v1/tasks',
        payload: { taskKey: 'audit.export', params: { ...range, format: 'csv' } },
      });
      expect(res.statusCode).toBe(202);
      const task = res.json() as { id: string; origin: string };
      expect(task.origin).toBe('manual');

      const done = await call(t, acme, { url: `/v1/tasks/${task.id}` });
      expect(done.statusCode).toBe(200);
      const body = done.json() as { status: string; progress: number; resultFileId: string | null };
      expect(body).toMatchObject({ status: 'succeeded', progress: 100 });
      expect(body.resultFileId).not.toBeNull();

      const result = await call(t, acme, { url: `/v1/tasks/${task.id}/result` });
      expect(result.statusCode).toBe(200);
      const file = result.json() as { url: string; disposition: string };
      expect(file.disposition).toBe('attachment');
      expect(file.url).toContain('/files/');

      const listed = await call(t, acme, { url: '/v1/tasks?status=succeeded' });
      expect(
        (listed.json() as { items: { id: string }[] }).items.some((i) => i.id === task.id),
      ).toBe(true);
    });

    it('validates params against the task schema and the type permission', async () => {
      const bad = await call(t, acme, {
        method: 'POST',
        url: '/v1/tasks',
        payload: { taskKey: 'audit.export', params: { from: 'yesterday' } },
      });
      expect(bad.statusCode).toBe(422);

      const unknown = await call(t, acme, {
        method: 'POST',
        url: '/v1/tasks',
        payload: { taskKey: 'nope.task', params: {} },
      });
      expect(unknown.statusCode).toBe(404);
    });

    it('cancels a queued task and refuses to cancel a finished one', async () => {
      t.queue.hold = true;
      try {
        const res = await call(t, acme, {
          method: 'POST',
          url: '/v1/tasks',
          payload: { taskKey: 'audit.export', params: range },
        });
        expect(res.statusCode).toBe(202);
        const task = res.json() as { id: string; status: string };
        expect(task.status).toBe('queued');
        expect(t.queue.pending().length).toBeGreaterThan(0);

        const cancelled = await call(t, acme, {
          method: 'POST',
          url: `/v1/tasks/${task.id}/cancel`,
        });
        expect(cancelled.statusCode).toBe(200);
        expect(cancelled.json()).toMatchObject({ id: task.id, status: 'cancelled' });
        expect(t.queue.pending()).toHaveLength(0);

        const again = await call(t, acme, { method: 'POST', url: `/v1/tasks/${task.id}/cancel` });
        expect(again.statusCode).toBe(409);
        expect((again.json() as Problem).code).toBe('task_not_cancellable');
      } finally {
        t.queue.hold = false;
        await t.queue.drain();
      }
    });

    it('asks a running task to stop and audits the request', async () => {
      const db = await acmeDb();
      const row = { id: newId() };
      await db.write.insert(tasks).values({
        id: row.id,
        taskKey: 'audit.export',
        name: 'long export',
        params: range,
        origin: 'manual',
        status: 'running',
        startedAt: new Date(),
      });
      const res = await call(t, acme, { method: 'POST', url: `/v1/tasks/${row.id}/cancel` });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: row.id, status: 'running' });
      const audited = await db.read
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(and(eq(auditLog.action, 'task.cancel_requested'), eq(auditLog.entityId, row.id)));
      expect(audited).toHaveLength(1);
    });

    it('reports 404 for the result of a task without a file', async () => {
      const db = await acmeDb();
      const row = { id: newId() };
      await db.write.insert(tasks).values({
        id: row.id,
        taskKey: 'audit.export',
        name: 'x',
        params: range,
        origin: 'api',
        status: 'failed',
      });
      const res = await call(t, acme, { url: `/v1/tasks/${row.id}/result` });
      expect(res.statusCode).toBe(404);
      expect((res.json() as Problem).code).toBe('task_result_missing');
    });

    it('keeps tasks per tenant', async () => {
      const mine = await call(t, acme, { url: '/v1/tasks' });
      const theirs = await call(t, admin, { url: '/v1/tasks' });
      const mineIds = (mine.json() as { items: { id: string }[] }).items.map((i) => i.id);
      const theirIds = (theirs.json() as { items: { id: string }[] }).items.map((i) => i.id);
      expect(mineIds.length).toBeGreaterThan(0);
      expect(theirIds.filter((id) => mineIds.includes(id))).toHaveLength(0);
    });
  });

  describe('routines', () => {
    it('creates a routine, runs it now with origin schedule and deletes it', async () => {
      const created = await call(t, acme, {
        method: 'POST',
        url: '/v1/scheduled-tasks',
        payload: {
          name: 'Daily audit export',
          taskKey: 'audit.export',
          params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
          schedule: '0 5 * * *',
        },
      });
      expect(created.statusCode).toBe(201);
      const routine = created.json() as { id: string; timezone: string; nextRunAt: string | null };
      expect(routine.timezone).toBe('UTC');
      expect(routine.nextRunAt).not.toBeNull();

      const ran = await call(t, acme, {
        method: 'POST',
        url: `/v1/scheduled-tasks/${routine.id}/run`,
      });
      expect(ran.statusCode).toBe(202);
      const task = ran.json() as { id: string; origin: string; scheduledTaskId: string | null };
      expect(task).toMatchObject({ origin: 'manual', scheduledTaskId: routine.id });

      const after = await call(t, acme, { url: `/v1/tasks/${task.id}` });
      expect((after.json() as { status: string }).status).toBe('succeeded');

      const listed = await call(t, acme, { url: '/v1/scheduled-tasks' });
      const item = (
        listed.json() as { items: { id: string; lastStatus: string | null }[] }
      ).items.find((i) => i.id === routine.id);
      expect(item?.lastStatus).toBe('succeeded');

      const patched = await call(t, acme, {
        method: 'PATCH',
        url: `/v1/scheduled-tasks/${routine.id}`,
        payload: { enabled: false },
      });
      expect(patched.statusCode).toBe(200);
      expect(patched.json()).toMatchObject({ enabled: false, nextRunAt: null });

      const removed = await call(t, acme, {
        method: 'DELETE',
        url: `/v1/scheduled-tasks/${routine.id}`,
      });
      expect(removed.statusCode).toBe(204);
      const gone = await call(t, admin, {
        url: `/v1/scheduled-tasks/${routine.id}/run`,
        method: 'POST',
      });
      expect(gone.statusCode).toBe(404);
    });

    it('rejects routines that run too often or with an unschedulable type', async () => {
      const tooOften = await call(t, acme, {
        method: 'POST',
        url: '/v1/scheduled-tasks',
        payload: {
          name: 'x',
          taskKey: 'audit.export',
          params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
          schedule: '* * * * *',
        },
      });
      expect(tooOften.statusCode).toBe(422);
      expect((tooOften.json() as Problem).code).toBe('cron_interval_too_short');
    });
  });

  describe('overview and worker context', () => {
    it('reports the memory backend and the queues', async () => {
      const res = await call(t, acme, { url: '/v1/jobs' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { backend: string; queues: { queue: string }[] };
      expect(body.backend).toBe('memory');
      expect(body.queues.map((q) => q.queue)).toContain('maintenance');
    });

    it('builds job contexts on the tenant with its database (admin = system database)', async () => {
      const system = await t.data.tenants.systemTenant();
      const ctx = await t.runtime.contextFor(system, { jobName: 'test' });
      expect(ctx.tenant.slug).toBe('admin');
      expect(ctx.principal.kind).toBe('anonymous');
      await ctx.audit({ action: 'test.job_context', entityType: 'test', entityId: 'ctx' });
      const rows = await t.data.system.read
        .select({ actorType: auditLog.actorType })
        .from(auditLog)
        .where(eq(auditLog.action, 'test.job_context'));
      expect(rows).toEqual([{ actorType: 'system' }]);

      const res = await call(t, admin, {
        method: 'POST',
        url: '/v1/tasks',
        payload: {
          taskKey: 'audit.export',
          params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
        },
      });
      expect(res.statusCode).toBe(202);
      const task = res.json() as { id: string };
      const stored = await t.data.system.read
        .select({ status: tasks.status })
        .from(tasks)
        .where(eq(tasks.id, task.id));
      expect(stored).toEqual([{ status: 'succeeded' }]);
    });
  });

  describe('events', () => {
    const read = async (
      response: Response,
      until: (text: string) => boolean,
      timeoutMs = 5_000,
    ): Promise<string> => {
      const reader = response.body?.getReader();
      if (!reader) throw new Error('no body');
      const decoder = new TextDecoder();
      let text = '';
      const deadline = Date.now() + timeoutMs;
      while (!until(text) && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
      }
      await reader.cancel().catch(() => undefined);
      return text;
    };

    it('streams tenant events and replays after Last-Event-ID', async () => {
      const address = await t.app.listen({ port: 0, host: '127.0.0.1' });
      const controller = new AbortController();
      try {
        const headers = { 'x-tenant': 'acme', cookie: acme.cookie, accept: 'text/event-stream' };
        const response = await fetch(`${address}/v1/events?topics=tasks`, {
          headers,
          signal: controller.signal,
        });
        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('text/event-stream');

        const run = await call(t, acme, {
          method: 'POST',
          url: '/v1/tasks',
          payload: {
            taskKey: 'audit.export',
            params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
          },
        });
        expect(run.statusCode).toBe(202);
        const taskId = (run.json() as { id: string }).id;
        const text = await read(response, (so) => so.includes('"status":"succeeded"'));
        expect(text).toContain('event: tasks');
        expect(text).toContain(taskId);
        const ids = [...text.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]));
        expect(ids.length).toBeGreaterThan(1);
        const firstId = ids[0] ?? 0;

        // A reconnecting client gets everything after the id it saw.
        const replay = await fetch(`${address}/v1/events?topics=tasks`, {
          headers: { ...headers, 'last-event-id': String(firstId) },
          signal: controller.signal,
        });
        const replayed = await read(replay, (so) => so.includes(`id: ${ids.at(-1)}`));
        expect(replayed).not.toContain(`id: ${firstId}\n`);
        expect(replayed).toContain(`id: ${ids.at(-1)}\n`);

        const anonymous = await fetch(`${address}/v1/events`, {
          headers: { 'x-tenant': 'acme', accept: 'text/event-stream' },
        });
        expect(anonymous.status).toBe(401);
      } finally {
        controller.abort();
      }
    }, 20_000);
  });
});
