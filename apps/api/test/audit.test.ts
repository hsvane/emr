/**
 * `ctx.audit()` and `GET /v1/audit` (spec §11.3, §10.4): entries land in the tenant database
 * inside the caller's transaction, the list route filters and paginates with signed cursors.
 */
import { Type } from '@sinclair/typebox';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, TEST_STATE_SECRET, type TestApp } from './support/app.js';
import { cursorCodec } from '../src/lib/cursor.js';
import { AppError } from '../src/lib/problem.js';
import { NoContent, errorResponses } from '../src/lib/schemas.js';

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

async function list(t: TestApp, query: Record<string, string> = {}, tenant?: string) {
  const res = await t.app.inject({
    method: 'GET',
    url: '/v1/audit',
    query,
    headers: tenant ? { 'x-tenant': tenant } : {},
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
    expect((await list(t, { actorType: 'user' }, 'acme')).body.items).toHaveLength(0);
    expect(
      (await list(t, { from: new Date(Date.now() + 60_000).toISOString() }, 'acme')).body.items,
    ).toHaveLength(0);
    expect(
      (await list(t, { to: new Date(Date.now() + 60_000).toISOString() }, 'acme')).body.items,
    ).toHaveLength(3);
    expect((await list(t, { actorType: 'robot' }, 'acme')).status).toBe(422);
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
