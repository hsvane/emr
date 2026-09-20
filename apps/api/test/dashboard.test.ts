/**
 * `GET /v1/dashboard` (spec §16.1): one call feeds the home page; each section is `null` when
 * the principal lacks the permission that guards the underlying list route.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startTestApp, type TestApp } from './support/app.js';
import { anonymous, asOwner, call, inviteAndAccept, login } from './support/auth.js';

describe('dashboard', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp();
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('rejects anonymous callers', async () => {
    const res = await call(t, anonymous(), { url: '/v1/dashboard' });
    expect(res.statusCode).toBe(401);
  });

  it('returns every section to the owner', async () => {
    const owner = await asOwner(t);
    const res = await call(t, owner, { url: '/v1/dashboard' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.users.total).toBeGreaterThanOrEqual(1);
    expect(body.users.active).toBeGreaterThanOrEqual(1);
    expect(body.users.active).toBeLessThanOrEqual(body.users.total);
    expect(body.files).toEqual({ total: expect.any(Number) });
    expect(Array.isArray(body.audit)).toBe(true);
    expect(body.audit.length).toBeGreaterThanOrEqual(1);
    expect(body.audit.length).toBeLessThanOrEqual(10);
    expect(body.audit[0]).toEqual(
      expect.objectContaining({ action: expect.any(String), createdAt: expect.any(String) }),
    );
  });

  it('nulls the sections a viewer cannot read', async () => {
    const owner = await asOwner(t);
    const viewer = await inviteAndAccept(t, owner, {
      email: 'viewer@example.test',
      roleKey: 'viewer',
    });
    const agent = await login(t, { email: viewer.email, password: viewer.password });
    const res = await call(t, agent, { url: '/v1/dashboard' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.users.total).toBeGreaterThanOrEqual(2);
    expect(body.files).toEqual({ total: expect.any(Number) });
    expect(body.audit).toBeNull();
  });
});
