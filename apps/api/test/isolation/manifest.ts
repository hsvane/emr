/**
 * Isolation manifest (spec §18.3, CLAUDE.md rule 12): every `/v1/*` route of the API, with the
 * factory that creates the resource the suite will try to reach from another tenant. The suite
 * itself (cross-tenant calls as user and API key, `X-Tenant` mismatch, cache/storage/job prefix
 * checks) arrives in Stage 6 together with sessions and API keys; until then `manifest.test.ts`
 * only proves that no route is missing here.
 */
import type { TestApp } from '../support/app.js';
import { asOwner, call, inviteAndAccept, stepUp } from '../support/auth.js';
import { multipartBody, PNG_1X1 } from '../support/multipart.js';

export interface IsolationEntry {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Route pattern as registered in Fastify (`/v1/users/:id`). */
  url: string;
  /**
   * Creates a resource in tenant A and returns the path parameters (and body, for mutations)
   * the suite will replay from tenant B. `null` for routes without per-resource state.
   */
  factory: ((t: TestApp, tenant: string) => Promise<IsolationFixture>) | null;
  /**
   * The route accepts requests without a resolved tenant (`config.tenant: false`): the suite
   * only checks that nothing it stores is attributed to a tenant it did not name.
   */
  tenantless?: true;
}

export interface IsolationFixture {
  params?: Record<string, string>;
  body?: unknown;
}

// --- factories (resources created in tenant A through its own API, as the seeded owner) -------

async function aRole(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/roles',
    payload: { key: `iso-${Date.now().toString(36)}`, name: 'Isolation', permissions: ['users.read'] },
  });
  return { params: { id: (res.json() as { id: string }).id }, body: { name: 'renamed' } };
}

async function aUser(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const user = await inviteAndAccept(t, owner, {
    email: `iso-${Date.now().toString(36)}@example.test`,
    roleKey: 'viewer',
  });
  return { params: { id: user.id }, body: { name: 'renamed' } };
}

async function anInvitation(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const roles = await call(t, owner, { url: '/v1/roles' });
  const viewer = (roles.json() as { id: string; key: string }[]).find((r) => r.key === 'viewer');
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/invitations',
    payload: { email: `iso-${Date.now().toString(36)}@example.test`, roleId: viewer?.id ?? '' },
  });
  return { params: { id: (res.json() as { id: string }).id } };
}

async function anApiKey(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await stepUp(t, await asOwner(t, tenant), t.owner.password);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/api-keys',
    payload: { name: 'isolation', scopes: ['users.read'] },
  });
  return { params: { id: (res.json() as { id: string }).id } };
}

/** Settings are keyed by name, not by id: the fixture only names a tenant key with a valid value. */
async function aSetting(): Promise<IsolationFixture> {
  return { params: { key: 'general.name' }, body: { value: 'Tenant A' } };
}

async function aFile(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const form = multipartBody([
    { name: 'file', value: PNG_1X1, filename: 'iso.png', contentType: 'image/png' },
  ]);
  const res = await call(t, owner, { method: 'POST', url: '/v1/files', ...form });
  return { params: { id: (res.json() as { id: string }).id }, body: { visibility: 'public' } };
}

async function aRoutine(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/scheduled-tasks',
    payload: {
      name: 'Isolation routine',
      taskKey: 'audit.export',
      params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
      schedule: '0 6 * * 1',
    },
  });
  return { params: { id: (res.json() as { id: string }).id }, body: { name: 'renamed' } };
}

async function aTask(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/tasks',
    payload: {
      taskKey: 'audit.export',
      params: { from: '2026-01-01T00:00:00.000Z', to: '2026-01-02T00:00:00.000Z' },
    },
  });
  return { params: { id: (res.json() as { id: string }).id } };
}

/** Crons are keyed by their registry key; the fixture names a tenant-adjustable one. */
async function aCron(): Promise<IsolationFixture> {
  return { params: { key: 'audit.retention' }, body: { enabled: true, schedule: '0 5 * * *' } };
}

export const manifest: IsolationEntry[] = [
  { method: 'GET', url: '/v1/audit', factory: null },
  { method: 'POST', url: '/v1/client-errors', factory: null, tenantless: true },
  { method: 'POST', url: '/v1/client-perf', factory: null, tenantless: true },
  { method: 'GET', url: '/v1/roles', factory: null },
  { method: 'POST', url: '/v1/roles', factory: null },
  { method: 'GET', url: '/v1/roles/:id', factory: aRole },
  { method: 'PATCH', url: '/v1/roles/:id', factory: aRole },
  { method: 'DELETE', url: '/v1/roles/:id', factory: aRole },
  { method: 'GET', url: '/v1/users', factory: null },
  { method: 'GET', url: '/v1/users/:id', factory: aUser },
  { method: 'PATCH', url: '/v1/users/:id', factory: aUser },
  { method: 'POST', url: '/v1/users/:id/logout', factory: aUser },
  { method: 'GET', url: '/v1/invitations', factory: null },
  { method: 'POST', url: '/v1/invitations', factory: null },
  { method: 'DELETE', url: '/v1/invitations/:id', factory: anInvitation },
  { method: 'GET', url: '/v1/api-keys', factory: null },
  { method: 'POST', url: '/v1/api-keys', factory: null },
  { method: 'DELETE', url: '/v1/api-keys/:id', factory: anApiKey },
  { method: 'GET', url: '/v1/settings', factory: null },
  { method: 'GET', url: '/v1/dashboard', factory: null },
  { method: 'PUT', url: '/v1/settings/:key', factory: aSetting },
  { method: 'GET', url: '/v1/files', factory: null },
  { method: 'POST', url: '/v1/files', factory: null },
  { method: 'GET', url: '/v1/files/:id', factory: aFile },
  { method: 'PATCH', url: '/v1/files/:id', factory: aFile },
  { method: 'GET', url: '/v1/files/:id/url', factory: aFile },
  { method: 'DELETE', url: '/v1/files/:id', factory: aFile },
  { method: 'GET', url: '/v1/email/log', factory: null },
  { method: 'POST', url: '/v1/email/test', factory: null },
  { method: 'GET', url: '/v1/crons', factory: null },
  { method: 'POST', url: '/v1/crons/preview', factory: null },
  { method: 'GET', url: '/v1/crons/:key', factory: aCron },
  { method: 'PUT', url: '/v1/crons/:key', factory: aCron },
  { method: 'DELETE', url: '/v1/crons/:key', factory: aCron },
  { method: 'POST', url: '/v1/crons/:key/run', factory: aCron },
  { method: 'GET', url: '/v1/crons/:key/runs', factory: aCron },
  { method: 'GET', url: '/v1/scheduled-tasks', factory: null },
  { method: 'POST', url: '/v1/scheduled-tasks', factory: null },
  { method: 'PATCH', url: '/v1/scheduled-tasks/:id', factory: aRoutine },
  { method: 'DELETE', url: '/v1/scheduled-tasks/:id', factory: aRoutine },
  { method: 'POST', url: '/v1/scheduled-tasks/:id/run', factory: aRoutine },
  { method: 'GET', url: '/v1/task-types', factory: null },
  { method: 'GET', url: '/v1/tasks', factory: null },
  { method: 'POST', url: '/v1/tasks', factory: null },
  { method: 'GET', url: '/v1/tasks/:id', factory: aTask },
  { method: 'POST', url: '/v1/tasks/:id/cancel', factory: aTask },
  { method: 'GET', url: '/v1/tasks/:id/result', factory: aTask },
  { method: 'GET', url: '/v1/jobs', factory: null },
  { method: 'GET', url: '/v1/events', factory: null },
];
