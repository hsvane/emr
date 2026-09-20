import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { testServer, type TestServer } from './helpers.js';
import { PROBLEM_CONTENT_TYPE } from '../src/lib/problem.js';
import { REQUESTED_WITH_HEADER, REQUESTED_WITH_VALUE } from '../src/plugins/security.js';
import { RELEASE } from '../src/release.js';

describe('server', () => {
  let server: TestServer;

  beforeAll(async () => {
    server = await testServer({ APP_ENV: 'development' });
  });

  afterAll(async () => {
    await server.close();
  });

  it('answers the liveness probe', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/health/live' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', service: 'api' });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers the readiness probe with the §17.3 shape', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      release: RELEASE,
      config: { hash: 'test-hash' },
      // The DB-less test server gets the in-memory stores (spec §12.1).
      stores: { backend: 'memory' },
      dependencies: [],
    });
  });

  it('echoes a valid client request id and replaces an invalid one', async () => {
    const valid = await server.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'abc-123' },
    });
    expect(valid.headers['x-request-id']).toBe('abc-123');

    const invalid = await server.app.inject({
      method: 'GET',
      url: '/health/live',
      headers: { 'x-request-id': 'not valid!' },
    });
    expect(invalid.headers['x-request-id']).not.toBe('not valid!');
    expect(invalid.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('serves the public configuration', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/public/config' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.appName).toBe(server.config.APP_NAME);
    expect(body.locales).toEqual({ default: 'en', supported: ['en', 'es'] });
    expect(body.tenancy).toEqual({ mode: 'single', resolution: 'path', pathPrefix: '/site' });
    expect(body.perf.slowPageMs).toBe(3000);
    expect(body.clientErrors.enabled).toBe(true);
  });

  it('returns Problem Details for unknown routes', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain(PROBLEM_CONTENT_TYPE);
    expect(res.json()).toMatchObject({
      type: 'https://mjolnir.dev/problems/not_found',
      title: 'Not found',
      status: 404,
      code: 'not_found',
      instance: '/nope',
      requestId: res.headers['x-request-id'],
    });
  });

  it('rejects state-changing requests without X-Requested-With before parsing the body', async () => {
    const res = await server.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: 'not json',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('csrf_rejected');
  });

  it('hides internals of unexpected errors and logs them', async () => {
    server.logs.lines.length = 0;
    const res = await server.app.inject({ method: 'GET', url: '/dev/error' });
    expect(res.statusCode).toBe(500);
    const body = res.json();
    expect(body).toMatchObject({ code: 'internal_error', title: 'Internal error', status: 500 });
    expect(body.detail).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('induced');

    const line = server.logs.lines.find((entry) => entry.msg === 'request failed');
    expect(line).toBeDefined();
    expect(line?.level).toBe('error');
    expect(line?.requestId).toBe(res.headers['x-request-id']);
    expect((line?.err as { message: string }).message).toBe('induced error');
    expect((line?.err as { stack?: string }).stack).toContain('induced error');
  });

  it('writes one line per request with the fixed fields of §17.1', async () => {
    server.logs.lines.length = 0;
    const res = await server.app.inject({ method: 'GET', url: '/public/config' });
    const line = server.logs.lines.find((entry) => entry.msg === 'request completed');
    expect(line).toMatchObject({
      level: 'info',
      service: 'api',
      env: 'development',
      release: 'test',
      requestId: res.headers['x-request-id'],
      method: 'GET',
      route: '/public/config',
      status: 200,
    });
    expect(typeof line?.time).toBe('string');
    expect(typeof line?.durationMs).toBe('number');
  });

  it('refuses client reports without a live session', async () => {
    for (const url of ['/v1/client-errors', '/v1/client-perf']) {
      const res = await server.app.inject({
        method: 'POST',
        url,
        headers: { [REQUESTED_WITH_HEADER]: REQUESTED_WITH_VALUE },
        payload: { message: 'boom', url: '/site/home', page: 'home', phase: 'render', durationMs: 1 },
      });
      expect(res.statusCode, url).toBe(401);
      expect(res.json().code).toBe('unauthorized');
    }
  });

  it('serves the OpenAPI document with the Problem component', async () => {
    const res = await server.app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths['/health/ready']).toBeDefined();
    expect(doc.components.schemas.Problem).toBeDefined();
  });

  it('does not register the dev routes outside development', async () => {
    const production = await testServer({ APP_ENV: 'production' });
    try {
      const res = await production.app.inject({ method: 'GET', url: '/dev/error' });
      expect(res.statusCode).toBe(404);
    } finally {
      await production.close();
    }
  });
});
