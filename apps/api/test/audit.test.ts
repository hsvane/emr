/**
 * `ctx.audit()` and `GET /v1/audit` (spec §11.3, §10.4): entries land in the tenant database
 * inside the caller's transaction, the list route filters and paginates with signed cursors.
 */
import { Type } from '@sinclair/typebox';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditLog } from '@mjolnir/db/schema/tenant';

import { startTestApp, TEST_STATE_SECRET, type TestApp } from './support/app.js';
import { asOwner, type Agent } from './support/auth.js';
import { cursorCodec } from '../src/lib/cursor.js';
import { AppError } from '../src/lib/problem.js';
import { NoContent, errorResponses } from '../src/lib/schemas.js';
import { createTenantStorage } from '../src/lib/storage.js';
import { exportExpiredAudit } from '../src/modules/audit/retention.js';

const Body = Type.Object({
  action: Type.String(),
  entityType: Type.String(),
  entityId: Type.Optional(Type.String()),
  fail: Type.Optional(Type.Boolean()),
});

async function extend(app: TestApp['app']): Promise<void> {
  app.post(
    '/v1/test-mutations',
    {
      config: { public: true },
      schema: { body: Body, response: { 204: NoContent, ...errorResponses } },
    },
    async (request, reply) => {
      const { ctx } = request;
      await ctx.db.transaction(async () => {
        await ctx.audit({
          action: request.body.action,
          entityType: request.body.entityType,
          ...(request.body.entityId !== undefined ? { entityId: request.body.entityId } : {}),
          before: null,
          after: { ok: true },
        });
        // A failure after the audit insert must roll the entry back with the rest of the work.
        if (request.body.fail) throw new AppError({ status: 409, code: 'conflict' });
      });
      return reply.code(204).send(null);
    },
  );
}

async function record(t: TestApp, body: Record<string, unknown>, tenant?: string) {
  return t.app.inject({
    method: 'POST',
    url: '/v1/test-mutations',
    headers: {
      'user-agent': 'vitest',
      'x-requested-with': 'mjolnir',
      ...(tenant ? { 'x-tenant': tenant } : {}),
    },
    payload: body,
  });
}

/** Owner sessions per tenant; reading the audit log needs `audit.read`. */
const agents = new Map<string, Agent>();
async function ownerOf(t: TestApp, tenant: string): Promise<Agent> {
  let agent = agents.get(tenant);
  if (!agent) {
    const owner = t.owners[tenant];
    if (!owner) throw new Error(`no owner for ${tenant}`);
    agent = await asOwner(t, tenant, owner);
    agents.set(tenant, agent);
  }
  return agent;
}

/**
 * Lists the tenant's audit log as its owner. The owner's own login is audited too, so the
 * default filter keeps only the entries the public test route wrote (`actorType: system`).
 */
async function list(t: TestApp, query: Record<string, string> = {}, tenant = 'acme') {
  const agent = await ownerOf(t, tenant);
  const res = await t.app.inject({
    method: 'GET',
    url: '/v1/audit',
    query: { actorType: 'system', ...query },
    headers: { 'x-tenant': tenant, cookie: agent.cookie },
  });
  return { status: res.statusCode, body: res.json() };
}

describe('audit log', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'beta' }],
      extend,
    });
  }, 180_000);
  afterAll(async () => {
    await t.close();
  });

  it('starts empty and answers the Paginated shape', async () => {
    const { status, body } = await list(t, {}, 'acme');
    expect(status).toBe(200);
    expect(body).toEqual({ items: [], nextCursor: null });
  });

  it('appends entries with the request metadata in the tenant database', async () => {
    const res = await record(
      t,
      { action: 'thing.created', entityType: 'thing', entityId: '1' },
      'acme',
    );
    expect(res.statusCode).toBe(204);

    const acme = await list(t, {}, 'acme');
    expect(acme.body.items).toHaveLength(1);
    expect(acme.body.items[0]).toMatchObject({
      actorType: 'system',
      actorId: null,
      impersonatorId: null,
      action: 'thing.created',
      entityType: 'thing',
      entityId: '1',
      before: null,
      after: { ok: true },
      ip: '127.0.0.1',
      userAgent: 'vitest',
      requestId: res.headers['x-request-id'],
    });
    expect(typeof acme.body.items[0].id).toBe('string');
    expect(new Date(acme.body.items[0].createdAt).getTime()).toBeGreaterThan(0);

    // Nothing of tenant A is visible from tenant B.
    expect((await list(t, {}, 'beta')).body.items).toEqual([]);
  });

  it('rolls the entry back with the failed transaction', async () => {
    const before = (await list(t, {}, 'acme')).body.items.length;
    const res = await record(
      t,
      { action: 'thing.failed', entityType: 'thing', fail: true },
      'acme',
    );
    expect(res.statusCode).toBe(409);
    expect((await list(t, {}, 'acme')).body.items).toHaveLength(before);
  });

  it('filters by action, entity and date range', async () => {
    await record(t, { action: 'user.updated', entityType: 'user', entityId: 'u1' }, 'acme');
    await record(t, { action: 'user.updated', entityType: 'user', entityId: 'u2' }, 'acme');

    expect((await list(t, { action: 'user.updated' }, 'acme')).body.items).toHaveLength(2);
    expect((await list(t, { entityType: 'user', entityId: 'u2' }, 'acme')).body.items).toHaveLength(
      1,
    );
    // The owner's login is the only entry a user wrote.
    const byUser = (await list(t, { actorType: 'user' }, 'acme')).body.items;
    expect(byUser.every((item: { action: string }) => item.action === 'auth.login')).toBe(true);
    expect(
      (await list(t, { from: new Date(Date.now() + 60_000).toISOString() }, 'acme')).body.items,
    ).toHaveLength(0);
    expect(
      (await list(t, { to: new Date(Date.now() + 60_000).toISOString() }, 'acme')).body.items,
    ).toHaveLength(3);
    expect((await list(t, { actorType: 'robot' }, 'acme')).status).toBe(422);
  });

  it('matches action, entity type and entity id by case-insensitive fragments', async () => {
    await record(
      t,
      { action: 'order.shipped', entityType: 'Order', entityId: 'ord_5f3a9c' },
      'acme',
    );
    await record(
      t,
      { action: 'order.cancelled', entityType: 'Order', entityId: 'ord_77b1' },
      'acme',
    );

    expect((await list(t, { action: 'ORDER.' }, 'acme')).body.items).toHaveLength(2);
    expect((await list(t, { action: 'shipp' }, 'acme')).body.items).toHaveLength(1);
    expect((await list(t, { entityType: 'rde' }, 'acme')).body.items).toHaveLength(2);
    expect((await list(t, { entityId: '5F3A' }, 'acme')).body.items).toHaveLength(1);
    // LIKE wildcards typed by the operator are literal characters, not patterns.
    expect((await list(t, { action: 'order%' }, 'acme')).body.items).toHaveLength(0);
    expect((await list(t, { entityId: 'ord_' }, 'acme')).body.items).toHaveLength(2);
    expect((await list(t, { entityId: 'ord__' }, 'acme')).body.items).toHaveLength(0);
  });

  it('pages newest-first with a signed cursor', async () => {
    for (let i = 0; i < 5; i += 1) {
      await record(t, { action: 'page.test', entityType: 'page', entityId: String(i) }, 'beta');
    }
    const first = await list(t, { action: 'page.test', limit: '2' }, 'beta');
    expect(first.body.items.map((e: { entityId: string }) => e.entityId)).toEqual(['4', '3']);
    expect(first.body.nextCursor).toBeTypeOf('string');

    const second = await list(
      t,
      { action: 'page.test', limit: '2', cursor: first.body.nextCursor },
      'beta',
    );
    expect(second.body.items.map((e: { entityId: string }) => e.entityId)).toEqual(['2', '1']);

    const third = await list(
      t,
      { action: 'page.test', limit: '2', cursor: second.body.nextCursor },
      'beta',
    );
    expect(third.body.items.map((e: { entityId: string }) => e.entityId)).toEqual(['0']);
    expect(third.body.nextCursor).toBeNull();
  });

  it('rejects forged or foreign cursors with 400 on the cursor field', async () => {
    const forged = cursorCodec('not-the-secret', 'audit').encode({
      createdAt: new Date().toISOString(),
      id: 'x',
    });
    const foreign = cursorCodec(TEST_STATE_SECRET, 'users').encode({
      createdAt: new Date().toISOString(),
      id: 'x',
    });
    const wrongShape = cursorCodec(TEST_STATE_SECRET, 'audit').encode({ page: 2 });
    for (const cursor of ['garbage', forged, foreign, wrongShape]) {
      const { status, body } = await list(t, { cursor }, 'beta');
      expect(status, cursor).toBe(400);
      expect(body).toMatchObject({
        code: 'validation_failed',
        errors: [{ path: '/cursor', code: 'invalid' }],
      });
    }
  });

  it('exports expired entries to audit/<yyyy-mm>.jsonl and deletes them', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'beta' });
    if (!tenant) throw new Error('beta missing');
    const db = await t.data.tenants.routerFor(tenant);
    const storage = createTenantStorage(t.storage, tenant.id);
    const log = t.loggers.logger;
    // Backdate two entries into different months; everything else stays inside the window.
    const before = await db.read.select({ id: auditLog.id }).from(auditLog);
    await record(t, { action: 'retention.old', entityType: 'thing', entityId: 'jan' }, 'beta');
    await record(t, { action: 'retention.old', entityType: 'thing', entityId: 'feb' }, 'beta');
    await record(t, { action: 'retention.old', entityType: 'thing', entityId: 'feb2' }, 'beta');
    const rows = await db.read.select().from(auditLog).where(eq(auditLog.action, 'retention.old'));
    const dates: Record<string, Date> = {
      jan: new Date('2020-01-15T10:00:00Z'),
      feb: new Date('2020-02-01T00:00:00Z'),
      feb2: new Date('2020-02-20T12:00:00Z'),
    };
    for (const row of rows) {
      await db.write
        .update(auditLog)
        .set({ createdAt: dates[row.entityId ?? ''] })
        .where(eq(auditLog.id, row.id));
    }

    const first = await exportExpiredAudit({ db, storage, log, retentionDays: 365, batch: 2 });
    expect(first.exported).toBe(3);
    expect(first.objects.sort()).toEqual(['audit/2020-01.jsonl', 'audit/2020-02.jsonl']);
    const remaining = await db.read
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'retention.old'));
    expect(remaining).toHaveLength(0);
    // Every other entry is untouched and the run itself is audited.
    const after = await db.read.select({ id: auditLog.id, action: auditLog.action }).from(auditLog);
    expect(after.length).toBe(before.length + 1);
    expect(after.find((row) => row.action === 'audit.retention')).toBeDefined();

    const read = async (key: string) => {
      const object = await storage.get(key);
      const chunks: Buffer[] = [];
      for await (const chunk of object.stream) chunks.push(Buffer.from(chunk as Buffer));
      return Buffer.concat(chunks).toString('utf8');
    };
    const jan = (await read('audit/2020-01.jsonl'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { entityId: string; after: unknown });
    expect(jan).toHaveLength(1);
    expect(jan[0]).toMatchObject({ entityId: 'jan', after: { ok: true } });
    const feb = (await read('audit/2020-02.jsonl'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { entityId: string });
    expect(feb.map((e) => e.entityId)).toEqual(['feb', 'feb2']);

    // A second run appends to the month file instead of overwriting it.
    await record(t, { action: 'retention.old', entityType: 'thing', entityId: 'jan2' }, 'beta');
    const [late] = await db.read
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'retention.old'));
    await db.write
      .update(auditLog)
      .set({ createdAt: new Date('2020-01-31T23:59:59Z') })
      .where(eq(auditLog.id, late?.id ?? ''));
    const second = await exportExpiredAudit({ db, storage, log, retentionDays: 365 });
    expect(second).toEqual({ exported: 1, objects: ['audit/2020-01.jsonl'] });
    expect((await read('audit/2020-01.jsonl')).trim().split('\n')).toHaveLength(2);
    // Nothing to do: no run entry either.
    expect(await exportExpiredAudit({ db, storage, log, retentionDays: 365 })).toEqual({
      exported: 0,
      objects: [],
    });
    // The other tenant never sees beta's exported objects.
    expect(await t.storage.exists(storage.keyFor('audit/2020-01.jsonl'))).toBe(true);
    const acme = await t.data.tenants.resolve({ slug: 'acme' });
    expect(await createTenantStorage(t.storage, acme?.id ?? '').exists('audit/2020-01.jsonl')).toBe(
      false,
    );
  });

  it('answers 503 service_unavailable on a server without a data layer', async () => {
    const { testServer } = await import('./helpers.js');
    const bare = await testServer();
    try {
      const res = await bare.app.inject({ method: 'GET', url: '/v1/audit' });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({
        code: 'service_unavailable',
        detail: 'database not configured',
      });
    } finally {
      await bare.close();
    }
  });
});
