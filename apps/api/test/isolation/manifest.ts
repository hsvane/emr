/**
 * Isolation manifest (spec §18.3, CLAUDE.md rule 12): every `/v1/*` route of the API, with the
 * factory that creates the resource the suite will try to reach from another tenant. The suite
 * itself (cross-tenant calls as user and API key, `X-Tenant` mismatch, cache/storage/job prefix
 * checks) lives in `suite.test.ts`; `manifest.test.ts` proves that no route is missing here.
 */
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';

import { newId } from '@mjolnir/db';
import { contacts, contentTranslations } from '@mjolnir/db/schema/tenant';

import type { TestApp } from '../support/app.js';
import { asOwner, call, inviteAndAccept, login, stepUp } from '../support/auth.js';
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
  /**
   * Serializes tenant A's resource for the before/after comparison when it has no list route to
   * read it from (the default reads `<list url>?limit=100` and finds the row by `id`/`key`).
   */
  snapshot?: (t: TestApp, tenant: string, params: Record<string, string>) => Promise<string>;
}

export interface IsolationFixture {
  params?: Record<string, string>;
  body?: unknown;
}

// --- factories (resources created in tenant A through its own API, as the seeded owner) -------

/** Every factory creates through the API; a refused creation is a bug in the suite, not isolation. */
function createdId(res: LightMyRequestResponse, what: string): string {
  if (res.statusCode < 200 || res.statusCode >= 300) {
    throw new Error(`${what} factory failed with ${res.statusCode}: ${res.body}`);
  }
  return (res.json() as { id: string }).id;
}

function ownerPassword(t: TestApp, tenant: string): string {
  return (t.owners[tenant] ?? t.owner).password;
}

async function aRole(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/roles',
    payload: {
      key: `iso_${Date.now().toString(36)}`,
      name: 'Isolation',
      permissions: ['users.read'],
    },
  });
  return { params: { id: createdId(res, 'role') }, body: { name: 'renamed' } };
}

async function aUser(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const user = await inviteAndAccept(t, owner, {
    email: `iso-${Date.now().toString(36)}@example.test`,
    roleKey: 'viewer',
  });
  return { params: { id: user.id }, body: { name: 'renamed' } };
}

/** A user of tenant A signed in once, so it has a session to list or revoke. */
async function aUserSession(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const user = await inviteAndAccept(t, owner, {
    email: `iso-s-${Date.now().toString(36)}@example.test`,
    roleKey: 'viewer',
  });
  await login(t, { email: user.email, password: user.password }, tenant);
  const res = await call(t, owner, { url: `/v1/users/${user.id}/sessions` });
  const [session] = res.json() as { id: string }[];
  if (!session) throw new Error(`user session factory failed: ${res.statusCode} ${res.body}`);
  return { params: { id: user.id, sessionId: session.id } };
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
  return { params: { id: createdId(res, 'resource') } };
}

async function anApiKey(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await stepUp(t, await asOwner(t, tenant), ownerPassword(t, tenant));
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/api-keys',
    payload: { name: 'isolation', scopes: ['users.read'] },
  });
  return { params: { id: createdId(res, 'resource') } };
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
  return { params: { id: createdId(res, 'resource') }, body: { visibility: 'public' } };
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
  return { params: { id: createdId(res, 'resource') }, body: { name: 'renamed' } };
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
  return { params: { id: createdId(res, 'resource') } };
}

/** Crons are keyed by their registry key; the fixture names a tenant-adjustable one. */
async function aCron(): Promise<IsolationFixture> {
  return { params: { key: 'audit.retention' }, body: { enabled: true, schedule: '0 5 * * *' } };
}

async function aPost(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/posts',
    payload: { body: 'Isolation post' },
  });
  return {
    params: { id: createdId(res, 'resource') },
    body: { body: 'edited', scheduledAt: '2999-01-01T00:00:00.000Z' },
  };
}

async function aLesson(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const owner = await asOwner(t, tenant);
  const res = await call(t, owner, {
    method: 'POST',
    url: '/v1/ai/lessons',
    payload: { summary: 'Isolation lesson', instruction: 'Answer in one sentence.' },
  });
  return { params: { id: createdId(res, 'resource') }, body: { summary: 'renamed' } };
}

/**
 * A contact with notes in tenant A, created through the data layer: contacts only come from
 * inbound webhooks, and the suite has no Meta channel. The params point the translation routes at
 * its `notes`; from tenant B the contact does not exist, so both routes must answer 404.
 */
async function aContactNote(t: TestApp, tenant: string): Promise<IsolationFixture> {
  const record = await t.data.tenants.resolve({ slug: tenant });
  if (!record) throw new Error(`tenant ${tenant} missing`);
  const db = await t.data.tenants.routerFor(record);
  const id = newId();
  const at = new Date();
  await db.write.insert(contacts).values({
    id,
    name: 'Isolation',
    picture: null,
    sourceLocale: 'es',
    timezone: null,
    notes: 'Cliente preferente, prefiere llamadas por la tarde.',
    notesLocale: 'es',
    createdAt: at,
    updatedAt: at,
  });
  return {
    params: { entityType: 'contact', entityId: id, field: 'notes' },
    body: { targetLocale: 'en', text: 'Preferred customer, prefers afternoon calls.' },
  };
}

/** Tenant A's contact and every translation row of it, read straight from its database. */
async function contactNoteSnapshot(
  t: TestApp,
  tenant: string,
  params: Record<string, string>,
): Promise<string> {
  const record = await t.data.tenants.resolve({ slug: tenant });
  if (!record) throw new Error(`tenant ${tenant} missing`);
  const db = await t.data.tenants.routerFor(record);
  const entityId = params.entityId ?? '';
  const contact = await db.write.select().from(contacts).where(eq(contacts.id, entityId));
  const rows = await db.write
    .select()
    .from(contentTranslations)
    .where(eq(contentTranslations.entityId, entityId));
  if (contact.length !== 1) throw new Error('contact note fixture missing');
  return JSON.stringify({ contact, rows });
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
  { method: 'PUT', url: '/v1/users/:id/avatar', factory: aUser },
  { method: 'DELETE', url: '/v1/users/:id/avatar', factory: aUser },
  { method: 'GET', url: '/v1/users/:id/sessions', factory: aUserSession },
  { method: 'DELETE', url: '/v1/users/:id/sessions/:sessionId', factory: aUserSession },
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
  // Inbox and channels routes (Stage 7)
  { method: 'GET', url: '/v1/inbox', factory: null },
  { method: 'GET', url: '/v1/inbox/:id', factory: null },
  { method: 'PATCH', url: '/v1/inbox/:id', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/read', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/messages', factory: null },
  { method: 'GET', url: '/v1/contacts/:id', factory: null },
  { method: 'PATCH', url: '/v1/contacts/:id', factory: null },
  { method: 'POST', url: '/v1/contacts/:id/merge', factory: null },
  { method: 'POST', url: '/v1/inbox/:id/translate-reply', factory: null },
  { method: 'GET', url: '/v1/channels', factory: null },
  { method: 'GET', url: '/v1/channels/:id', factory: null },
  { method: 'PATCH', url: '/v1/channels/:id', factory: null },
  { method: 'DELETE', url: '/v1/channels/:id', factory: null },
  { method: 'GET', url: '/v1/channels/:id/templates', factory: null },
  { method: 'GET', url: '/v1/channels/:id/templates/sync', factory: null },
  { method: 'GET', url: '/v1/integrations/meta/authorize', factory: null },
  // The callback's tenant travels in the signed OAuth `state`, not a resolved hint (route-policy.ts).
  { method: 'GET', url: '/v1/integrations/meta/callback', factory: null, tenantless: true },
  { method: 'POST', url: '/v1/integrations/meta/assets/select', factory: null },
  // Publishing routes (Stage 8)
  { method: 'GET', url: '/v1/posts', factory: null },
  { method: 'POST', url: '/v1/posts', factory: null },
  { method: 'GET', url: '/v1/posts/:id', factory: aPost },
  { method: 'PATCH', url: '/v1/posts/:id', factory: aPost },
  { method: 'DELETE', url: '/v1/posts/:id', factory: aPost },
  { method: 'POST', url: '/v1/posts/:id/validate', factory: aPost },
  { method: 'POST', url: '/v1/posts/:id/publish', factory: aPost },
  { method: 'POST', url: '/v1/posts/:id/schedule', factory: aPost },
  { method: 'POST', url: '/v1/posts/:id/cancel', factory: aPost },
  { method: 'POST', url: '/v1/posts/:id/retry', factory: aPost },
  // AI routes (Stage 12); mounted only when `AI_ENABLED` is on.
  { method: 'POST', url: '/v1/ai/run', factory: null },
  { method: 'GET', url: '/v1/ai/status', factory: null },
  { method: 'POST', url: '/v1/ai/test', factory: null },
  { method: 'GET', url: '/v1/ai/interactions', factory: null },
  // No factory: an `ai_interactions` row is only ever written by a call that reached a provider
  // (engine.ts refuses before recording when none is configured), and the suite has none.
  { method: 'GET', url: '/v1/ai/interactions/:id', factory: null },
  { method: 'POST', url: '/v1/ai/interactions/:id/feedback', factory: null },
  { method: 'GET', url: '/v1/ai/lessons', factory: null },
  { method: 'POST', url: '/v1/ai/lessons', factory: null },
  { method: 'PUT', url: '/v1/ai/lessons/:id', factory: aLesson },
  { method: 'DELETE', url: '/v1/ai/lessons/:id', factory: aLesson },
  // Content translation routes (Stage 11). Translations are rows about another tenant's entity:
  // the entity id factory is a contact, whose notes are the translatable field.
  { method: 'GET', url: '/v1/translations/review-queue', factory: null },
  { method: 'POST', url: '/v1/translations/health', factory: null },
  {
    method: 'POST',
    url: '/v1/translations/:entityType/:entityId/:field',
    factory: aContactNote,
    snapshot: contactNoteSnapshot,
  },
  {
    method: 'PUT',
    url: '/v1/translations/:entityType/:entityId/:field',
    factory: aContactNote,
    snapshot: contactNoteSnapshot,
  },
];
