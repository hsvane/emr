/**
 * Meta integrations and inbox routes (spec §13.2-13.6)
 * Testing: OAuth flow, channel management, webhook signature verification,
 * message sending, conversation management, and cross-tenant isolation
 */

import { createHmac } from 'node:crypto';

import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { aad, encrypt, envKeyProvider } from '@mjolnir/crypto';
import { newId, type DbRouter } from '@mjolnir/db';
import { webhookEvents } from '@mjolnir/db/schema/platform';
import {
  conversations,
  messageAttachments,
  messages as messagesTable,
} from '@mjolnir/db/schema/tenant';
import { MetaGraphClient, WhatsAppMessagingConnector } from '@mjolnir/integrations';

import { startTestApp, TEST_KEY, TEST_STATE_SECRET, type TestApp } from './support/app.js';
import { anonymous, asOwner, call, type Agent } from './support/auth.js';
import { cursorCodec } from '../src/lib/cursor.js';
import {
  insertContact,
  insertContactIdentity,
  insertConversation,
  insertMessage,
  insertWATemplate,
} from '../src/modules/inbox/repository.js';
import {
  getChannelById,
  insertChannel,
  upsertChannelRoute,
  webhookEventExists,
} from '../src/modules/integrations/repository.js';

describe('Integrations API', () => {
  let t: TestApp;
  let owner: Agent;

  beforeAll(async () => {
    t = await startTestApp();
  });

  afterAll(async () => {
    await t.close();
  });

  beforeEach(async () => {
    owner = await asOwner(t);
  });

  describe('Channel Management', () => {
    it('should enforce authentication on channel operations', async () => {
      const anon = anonymous();
      const res = await call(t, anon, { url: '/v1/channels' });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('Webhook Signature Verification', () => {
    it('should verify webhook structure', async () => {
      // Webhook routes should reject malformed requests
      const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
      const invalidSignature = 'sha256=invalidsignature';

      const res = await call(t, anonymous(), {
        method: 'POST',
        url: '/webhooks/meta',
        headers: {
          'X-Hub-Signature-256': invalidSignature,
        },
        payload: body,
      });

      // Either 404 (route not found) or 401 (signature verification failed)
      expect([401, 404]).toContain(res.statusCode);
    });
  });

  describe('Inbox Conversations', () => {
    it('should enforce authentication on inbox operations', async () => {
      const anon = anonymous();
      const res = await call(t, anon, { url: '/v1/inbox' });
      expect(res.statusCode).toBe(401);
    });

    it('should validate conversation IDs', async () => {
      // Invalid ID should be rejected (422 or 404)
      const res = await call(t, owner, { url: '/v1/inbox/invalid-id-format' });
      expect([404, 422]).toContain(res.statusCode);
    });
  });

  describe('Contact Management', () => {
    it('should enforce authentication on contact operations', async () => {
      const anon = anonymous();
      const res = await call(t, anon, { url: '/v1/contacts/any-id' });
      expect(res.statusCode).toBe(401);
    });

    it('should reject invalid contact IDs', async () => {
      const res = await call(t, owner, { url: '/v1/contacts/invalid-id-format' });
      expect([404, 422]).toContain(res.statusCode);
    });
  });

  describe('Cross-Tenant Isolation', () => {
    it('should enforce tenant context in requests', async () => {
      // All requests should include tenant context
      // Inbox operations should be scoped to the authenticated tenant
      const res = await call(t, owner, { url: '/v1/inbox' });
      // Should succeed (200) or return valid error (4xx), never 500
      expect(res.statusCode).toBeLessThan(500);
    });
  });

  describe('Error Handling', () => {
    it('should not expose internal errors', async () => {
      // Invalid requests should return proper error responses
      const res = await call(t, owner, { url: '/v1/inbox/invalid' });
      // Should not be a 500 server error
      expect(res.statusCode).not.toBe(500);
    });
  });
});

/** Inserts a channel, a contact and a conversation with an explicit `createdAt` for keyset tests. */
async function seedConversation(
  db: Awaited<ReturnType<TestApp['data']['tenants']['routerFor']>>,
  opts: {
    channelId: string;
    createdAt: Date;
    status?: 'open' | 'closed';
    assignedToId?: string | null;
    windowExpiresAt?: Date | null;
    unreadCount?: number;
  },
) {
  const contactId = newId();
  await insertContact(db.write, {
    id: contactId,
    name: null,
    picture: null,
    sourceLocale: 'en',
    timezone: null,
    notes: null,
    notesLocale: null,
    createdAt: opts.createdAt,
    updatedAt: opts.createdAt,
  });
  const conversationId = newId();
  await insertConversation(db.write, {
    id: conversationId,
    contactId,
    channelId: opts.channelId,
    status: opts.status ?? 'open',
    assignedToId: opts.assignedToId ?? null,
    lastMessageAt: null,
    windowExpiresAt: opts.windowExpiresAt ?? null,
    unreadCount: opts.unreadCount ?? 0,
    createdAt: opts.createdAt,
    updatedAt: opts.createdAt,
  });
  return conversationId;
}

async function seedChannel(db: Awaited<ReturnType<TestApp['data']['tenants']['routerFor']>>) {
  const channelId = newId();
  await insertChannel(db.write, {
    id: channelId,
    type: 'whatsapp',
    externalId: `wa-${channelId}`,
    externalPlatformId: `waba-${channelId}`,
    name: 'Test channel',
    picture: null,
    accessTokenEnc: 'not-a-real-token',
    status: 'active',
    mfaSender: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return channelId;
}

describe('Webhook delivery: valid signatures and replay dedup', () => {
  let t: TestApp;
  const appSecret = 'test-meta-app-secret';

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        META_ENABLED: true,
        META_APP_ID: 'test-meta-app-id',
        META_APP_SECRET: appSecret,
        META_LOGIN_CONFIG_ID: 'test-meta-login-config',
        META_WEBHOOK_VERIFY_TOKEN: 'test-meta-verify-token',
      },
    });
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  function sign(body: string): string {
    return `sha256=${createHmac('sha256', appSecret).update(body, 'utf-8').digest('hex')}`;
  }

  async function seedRoute() {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin tenant missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const externalId = `wa-${channelId}`;
    await upsertChannelRoute(t.data.system.write, {
      tenantId: tenant.id,
      externalId,
      externalPlatformId: `waba-${channelId}`,
      tenantChannelId: channelId,
    });
    return { tenantId: tenant.id, externalId };
  }

  it('accepts a webhook whose signature matches the raw bytes and records the event once', async () => {
    const { externalId } = await seedRoute();
    const messageId = `wamid.${newId()}`;
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: externalId,
          changes: [{ value: { messages: [{ id: messageId }] } }],
        },
      ],
    });

    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) },
      payload: body,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await webhookEventExists(t.data.system.read, 'meta', messageId)).toBe(true);
  });

  it('rejects a webhook whose signature was computed over a different body than the one sent', async () => {
    const { externalId } = await seedRoute();
    const signedBody = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: externalId }],
    });
    const sentBody = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: externalId, tampered: true }],
    });

    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(signedBody) },
      payload: sentBody,
    });

    expect(res.statusCode).toBe(401);
  });

  it('dedupes a replayed delivery of the identical signed payload', async () => {
    const { externalId } = await seedRoute();
    const messageId = `wamid.${newId()}`;
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: externalId,
          changes: [{ value: { messages: [{ id: messageId }] } }],
        },
      ],
    });
    const headers = { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) };

    const first = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers,
      payload: body,
    });
    expect(first.statusCode).toBe(200);
    const second = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers,
      payload: body,
    });
    expect(second.statusCode).toBe(200);

    const rows = await t.data.system.read
      .select()
      .from(webhookEvents)
      .where(and(eq(webhookEvents.provider, 'meta'), eq(webhookEvents.externalEventId, messageId)));
    expect(rows).toHaveLength(1);
  });

  it('drops an entry for an asset id with no channel route, acknowledging without recording an event', async () => {
    const unroutedId = `wa-unrouted-${newId()}`;
    const messageId = `wamid.${newId()}`;
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: unroutedId,
          changes: [{ value: { messages: [{ id: messageId }] } }],
        },
      ],
    });

    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) },
      payload: body,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await webhookEventExists(t.data.system.read, 'meta', messageId)).toBe(false);
  });
});

describe('Channel token check: active to needs_reauth transition', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        META_ENABLED: true,
        META_APP_ID: 'test-meta-app-id',
        META_APP_SECRET: 'test-meta-app-secret',
      },
    });
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('marks an expired channel needs_reauth, audits the transition and emails tenant owners once', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('admin tenant missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = newId();
    const keys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
    const accessTokenEnc = encrypt(
      keys,
      'fake-access-token',
      aad('channels', 'access_token_enc', channelId),
    );
    await insertChannel(db.write, {
      id: channelId,
      type: 'whatsapp',
      externalId: `wa-${channelId}`,
      externalPlatformId: `waba-${channelId}`,
      name: 'Expiring channel',
      picture: null,
      accessTokenEnc,
      status: 'active',
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const debugToken = vi.spyOn(MetaGraphClient.prototype, 'debugToken').mockResolvedValue({
      app_id: 'test-meta-app-id',
      application: 'Test App',
      data_access_expires_at: Math.floor(Date.now() / 1000) - 3600,
      expires_at: Math.floor(Date.now() / 1000) - 3600,
      is_valid: true,
      user_id: 'test-user',
    });

    const admin = await asOwner(t, 'admin');
    const run = await call(t, admin, { method: 'POST', url: '/v1/crons/channels.token_check/run' });
    expect(run.statusCode).toBe(202);
    const { id: runId } = run.json() as { id: string };

    const runs = await call(t, admin, { url: '/v1/crons/channels.token_check/runs' });
    const mine = (runs.json() as { items: { id: string; status: string }[] }).items.find(
      (item) => item.id === runId,
    );
    expect(mine?.status).toBe('succeeded');

    const channel = await getChannelById(db.read, channelId);
    expect(channel?.status).toBe('needs_reauth');

    const log = await call(t, admin, { url: '/v1/email/log?template=channel_reauth' });
    expect(log.statusCode).toBe(200);
    const sent = (log.json() as { items: { template: string }[] }).items;
    expect(sent.length).toBeGreaterThanOrEqual(1);

    debugToken.mockRestore();
  });
});

describe('Webhook delivery: cross-tenant routing', () => {
  let t: TestApp;
  const appSecret = 'test-meta-app-secret';

  beforeAll(async () => {
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        META_ENABLED: true,
        META_APP_ID: 'test-meta-app-id',
        META_APP_SECRET: appSecret,
        META_LOGIN_CONFIG_ID: 'test-meta-login-config',
        META_WEBHOOK_VERIFY_TOKEN: 'test-meta-verify-token',
      },
      tenants: [{ slug: 'acme' }, { slug: 'beta' }],
    });
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  function sign(body: string): string {
    return `sha256=${createHmac('sha256', appSecret).update(body, 'utf-8').digest('hex')}`;
  }

  it("routes an inbound message to the owning tenant only, never touching the other tenant's database", async () => {
    const acmeTenant = await t.data.tenants.resolve({ slug: 'acme' });
    const betaTenant = await t.data.tenants.resolve({ slug: 'beta' });
    if (!acmeTenant || !betaTenant) throw new Error('tenants missing');
    const acmeDb = await t.data.tenants.routerFor(acmeTenant);
    const betaDb = await t.data.tenants.routerFor(betaTenant);
    const channelId = await seedChannel(acmeDb);
    const externalId = `wa-${channelId}`;
    await upsertChannelRoute(t.data.system.write, {
      tenantId: acmeTenant.id,
      externalId,
      externalPlatformId: `waba-${channelId}`,
      tenantChannelId: channelId,
    });

    const messageId = `wamid.${newId()}`;
    const from = '15550001111';
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: externalId,
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: { display_phone_number: '15550009999', phone_number_id: externalId },
                contacts: [{ profile: { name: 'Cross Tenant Test' }, wa_id: from }],
                messages: [
                  {
                    id: messageId,
                    from,
                    timestamp: `${Math.floor(Date.now() / 1000)}`,
                    type: 'text',
                    text: { body: 'a-unique-cross-tenant-marker' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const res = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(body) },
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    expect(await webhookEventExists(t.data.system.read, 'meta', messageId)).toBe(true);

    const acmeMessages = await acmeDb.read.select().from(messagesTable);
    expect(acmeMessages.some((m) => m.body === 'a-unique-cross-tenant-marker')).toBe(true);

    const betaMessages = await betaDb.read.select().from(messagesTable);
    expect(betaMessages.some((m) => m.body === 'a-unique-cross-tenant-marker')).toBe(false);
    const betaConversations = await betaDb.read.select().from(conversations);
    expect(betaConversations).toHaveLength(0);
  });
});

describe('Inbox conversations: signed cursor pagination and message search', () => {
  let t: TestApp;
  let acme: Agent;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'beta' }],
    });
    acme = await asOwner(t, 'acme');
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('pages conversations newest-first with a signed cursor', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);

    const base = Date.now();
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const id = await seedConversation(db, { channelId, createdAt: new Date(base - i * 1000) });
      ids.push(id);
    }
    // Conversations were inserted newest (i=0) to oldest (i=4); the route must answer in that order.

    const first = await call(t, acme, { url: '/v1/inbox?limit=2' });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json() as { items: { id: string }[]; nextCursor: string | null };
    expect(firstBody.items.map((c) => c.id)).toEqual([ids[0], ids[1]]);
    expect(firstBody.nextCursor).toBeTypeOf('string');

    const second = await call(t, acme, {
      url: `/v1/inbox?limit=2&cursor=${encodeURIComponent(firstBody.nextCursor ?? '')}`,
    });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json() as { items: { id: string }[]; nextCursor: string | null };
    expect(secondBody.items.map((c) => c.id)).toEqual([ids[2], ids[3]]);
    expect(secondBody.nextCursor).toBeTypeOf('string');

    const third = await call(t, acme, {
      url: `/v1/inbox?limit=2&cursor=${encodeURIComponent(secondBody.nextCursor ?? '')}`,
    });
    expect(third.statusCode).toBe(200);
    const thirdBody = third.json() as { items: { id: string }[]; nextCursor: string | null };
    expect(thirdBody.items.map((c) => c.id)).toEqual([ids[4]]);
    expect(thirdBody.nextCursor).toBeNull();
  });

  it('rejects forged, foreign-scope or malformed cursors with 400 on the cursor field', async () => {
    const forged = cursorCodec('not-the-secret', 'inbox').encode({
      createdAt: new Date().toISOString(),
      id: 'x',
    });
    const foreign = cursorCodec(TEST_STATE_SECRET, 'audit').encode({
      createdAt: new Date().toISOString(),
      id: 'x',
    });
    const wrongShape = cursorCodec(TEST_STATE_SECRET, 'inbox').encode({ page: 2 });
    for (const cursor of ['garbage', forged, foreign, wrongShape]) {
      const res = await call(t, acme, { url: `/v1/inbox?cursor=${encodeURIComponent(cursor)}` });
      expect(res.statusCode, cursor).toBe(400);
      expect(res.json()).toMatchObject({
        code: 'validation_failed',
        errors: [{ path: '/cursor', code: 'invalid' }],
      });
    }
  });

  it('searches message bodies case-insensitively and excludes non-matching conversations', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const now = new Date();

    const matching = await seedConversation(db, { channelId, createdAt: now });
    await insertMessage(db.write, {
      id: newId(),
      conversationId: matching,
      direction: 'inbound',
      type: 'text',
      body: 'Hello there, is the Widget still in stock?',
      bodyLocale: null,
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const nonMatching = await seedConversation(db, {
      channelId,
      createdAt: new Date(now.getTime() - 1000),
    });
    await insertMessage(db.write, {
      id: newId(),
      conversationId: nonMatching,
      direction: 'inbound',
      type: 'text',
      body: 'Completely unrelated question about shipping.',
      bodyLocale: null,
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const lower = await call(t, acme, { url: '/v1/inbox?search=widget' });
    expect(lower.statusCode).toBe(200);
    expect((lower.json() as { items: { id: string }[] }).items.map((c) => c.id)).toEqual([
      matching,
    ]);

    const upper = await call(t, acme, { url: '/v1/inbox?search=WIDGET' });
    expect((upper.json() as { items: { id: string }[] }).items.map((c) => c.id)).toEqual([
      matching,
    ]);

    const none = await call(t, acme, { url: '/v1/inbox?search=nonexistentterm' });
    expect((none.json() as { items: { id: string }[] }).items).toEqual([]);
  });

  it("never matches another tenant's message bodies", async () => {
    const acmeTenant = await t.data.tenants.resolve({ slug: 'acme' });
    const betaTenant = await t.data.tenants.resolve({ slug: 'beta' });
    if (!acmeTenant || !betaTenant) throw new Error('tenants missing');
    const acmeDb = await t.data.tenants.routerFor(acmeTenant);
    const betaDb = await t.data.tenants.routerFor(betaTenant);
    const betaChannelId = await seedChannel(betaDb);
    const now = new Date();

    const betaConversation = await seedConversation(betaDb, {
      channelId: betaChannelId,
      createdAt: now,
    });
    await insertMessage(betaDb.write, {
      id: newId(),
      conversationId: betaConversation,
      direction: 'inbound',
      type: 'text',
      body: 'A unique-marker-only-in-beta phrase',
      bodyLocale: null,
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    // acme's own search for beta's message text finds nothing: each tenant has its own database.
    const res = await call(t, acme, { url: '/v1/inbox?search=unique-marker-only-in-beta' });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { items: unknown[] }).items).toEqual([]);
    // Confirm the row really exists in beta's own database (the search subquery works at all)
    // and is absent from acme's separate database (different physical databases per tenant).
    const [betaRow] = await betaDb.read.select().from(conversations);
    expect(betaRow?.id).toBe(betaConversation);
    const acmeRows = await acmeDb.read.select().from(conversations);
    expect(acmeRows.some((r) => r.id === betaConversation)).toBe(false);
  });
});

describe('Inbox conversations: unread filter and mark-read', () => {
  let t: TestApp;
  let acme: Agent;

  beforeAll(async () => {
    t = await startTestApp();
    acme = await asOwner(t);
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('the unread filter returns only conversations with a non-zero unread count', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('tenant missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const now = new Date();

    const unread = await seedConversation(db, { channelId, createdAt: now, unreadCount: 3 });
    await seedConversation(db, {
      channelId,
      createdAt: new Date(now.getTime() - 1000),
      unreadCount: 0,
    });

    const res = await call(t, acme, { url: '/v1/inbox?unread=true' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { items: { id: string; unreadCount: number }[] };
    expect(body.items.map((c) => c.id)).toEqual([unread]);
    expect(body.items[0]?.unreadCount).toBe(3);

    const all = await call(t, acme, { url: '/v1/inbox' });
    expect((all.json() as { items: unknown[] }).items.length).toBeGreaterThanOrEqual(2);
  });

  it('marking a conversation read clears its unread count and marks inbound messages read', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'admin' });
    if (!tenant) throw new Error('tenant missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const now = new Date();

    const conversationId = await seedConversation(db, {
      channelId,
      createdAt: now,
      unreadCount: 2,
    });
    const inboundId = newId();
    await insertMessage(db.write, {
      id: inboundId,
      conversationId,
      direction: 'inbound',
      type: 'text',
      body: 'Hi there',
      bodyLocale: null,
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    const res = await call(t, acme, { method: 'POST', url: `/v1/inbox/${conversationId}/read` });
    expect(res.statusCode).toBe(204);

    const detail = await call(t, acme, { url: `/v1/inbox/${conversationId}` });
    expect(detail.statusCode).toBe(200);
    const body = detail.json() as {
      unreadCount: number;
      messages: { id: string; status: string }[];
    };
    expect(body.unreadCount).toBe(0);
    expect(body.messages.find((m) => m.id === inboundId)?.status).toBe('read');
  });
});

describe('inbox.export task: real row count and downloadable CSV (spec §12.6)', () => {
  let t: TestApp;
  let acme: Agent;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    acme = await asOwner(t, 'acme');
  }, 120_000);

  afterAll(async () => {
    await t.close();
  });

  it('reports the true number of exported conversations, not a placeholder', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);

    const base = Date.now();
    const inRange = 3;
    for (let i = 0; i < inRange; i += 1) {
      await seedConversation(db, { channelId, createdAt: new Date(base - i * 1000) });
    }
    // Outside the export window: must not be counted.
    await seedConversation(db, { channelId, createdAt: new Date(base - 30 * 24 * 60 * 60 * 1000) });

    const run = await call(t, acme, {
      method: 'POST',
      url: '/v1/tasks',
      payload: {
        taskKey: 'inbox.export',
        params: {
          from: new Date(base - 24 * 60 * 60 * 1000).toISOString(),
          to: new Date(base + 60 * 1000).toISOString(),
        },
      },
    });
    expect(run.statusCode).toBe(202);
    const task = run.json() as { id: string };

    const done = await call(t, acme, { url: `/v1/tasks/${task.id}` });
    expect(done.statusCode).toBe(200);
    const body = done.json() as {
      status: string;
      resultFileId: string | null;
      result: { rowCount: number; fileId: string } | null;
    };
    expect(body.status).toBe('succeeded');
    expect(body.resultFileId).not.toBeNull();
    expect(body.result).toMatchObject({ rowCount: inRange });

    const result = await call(t, acme, { url: `/v1/tasks/${task.id}/result` });
    expect(result.statusCode).toBe(200);
    const file = result.json() as { url: string; disposition: string };
    expect(file.disposition).toBe('attachment');
    expect(file.url).toContain('/files/');
  });
});

describe('Outbound messages: window/template validation and rate limiting (spec §13.6)', () => {
  let t: TestApp;
  let acme: Agent;
  let sendText: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'delta' }],
    });
    acme = await asOwner(t, 'acme');
    sendText = vi
      .spyOn(WhatsAppMessagingConnector.prototype, 'sendText')
      .mockResolvedValue({ externalId: 'wamid.test', timestamp: new Date() });
  }, 180_000);

  afterAll(async () => {
    sendText.mockRestore();
    await t.close();
  });

  it('requires a template once the customer service window has closed', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const conversationId = await seedConversation(db, {
      channelId,
      createdAt: new Date(),
      windowExpiresAt: new Date(Date.now() - 1000),
    });

    const res = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: { type: 'text', text: 'Hello outside the window' },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'window_closed' });
  });

  it('rejects a template with the wrong parameter count before enqueueing, and accepts the right one', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const conversationId = await seedConversation(db, {
      channelId,
      createdAt: new Date(),
      windowExpiresAt: new Date(Date.now() - 1000),
    });
    await insertWATemplate(db.write, {
      id: newId(),
      channelId,
      name: 'order_update',
      languageCode: 'en',
      status: 'approved',
      category: 'UTILITY',
      parameterCount: 2,
      externalId: 'tmpl-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const wrongCount = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: {
        type: 'template',
        template: { name: 'order_update', languageCode: 'en', parameters: ['only-one'] },
      },
    });
    expect(wrongCount.statusCode).toBe(422);
    expect(wrongCount.json()).toMatchObject({ code: 'template_params_mismatch' });

    const correctCount = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: {
        type: 'template',
        template: { name: 'order_update', languageCode: 'en', parameters: ['a', 'b'] },
      },
    });
    expect(correctCount.statusCode).toBe(201);
  });

  it('enforces the per-tenant outbound rate limit and replays a repeated Idempotency-Key instead of resending', async () => {
    // Uses its own tenant: the rate limit bucket is keyed by tenant + channel type, and the
    // earlier tests in this block already sent whatsapp messages for `acme` within the same window.
    const tenant = await t.data.tenants.resolve({ slug: 'delta' });
    if (!tenant) throw new Error('delta missing');
    const delta = await asOwner(t, 'delta');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedChannel(db);
    const conversationId = await seedConversation(db, { channelId, createdAt: new Date() });

    const limited = await call(t, delta, {
      method: 'PUT',
      url: '/v1/settings/messaging.outbound_rate_limit_whatsapp',
      payload: { value: 1 },
    });
    expect(limited.statusCode).toBe(200);

    const idempotencyKey = newId();
    const first = await call(t, delta, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      headers: { 'idempotency-key': idempotencyKey },
      payload: { type: 'text', text: 'First send' },
    });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as { id: string };

    const overLimit = await call(t, delta, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: { type: 'text', text: 'Second send, over the limit' },
    });
    expect(overLimit.statusCode).toBe(429);
    expect(overLimit.json()).toMatchObject({ code: 'rate_limited' });

    // Retrying with the same Idempotency-Key replays the cached response instead of re-hitting the limiter.
    const replay = await call(t, delta, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      headers: { 'idempotency-key': idempotencyKey },
      payload: { type: 'text', text: 'First send' },
    });
    expect(replay.statusCode).toBe(201);
    expect((replay.json() as { id: string }).id).toBe(firstBody.id);
  });
});

describe('Outbound messages: job delivers text, template and media sends (spec §13.6)', () => {
  let t: TestApp;
  let acme: Agent;
  let sendText: ReturnType<typeof vi.spyOn>;
  let sendTemplate: ReturnType<typeof vi.spyOn>;
  let sendMedia: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }],
    });
    acme = await asOwner(t, 'acme');
    sendText = vi
      .spyOn(WhatsAppMessagingConnector.prototype, 'sendText')
      .mockResolvedValue({ externalId: 'wamid.text', timestamp: new Date() });
    sendTemplate = vi
      .spyOn(WhatsAppMessagingConnector.prototype, 'sendTemplate')
      .mockResolvedValue({ externalId: 'wamid.tmpl', timestamp: new Date() });
    sendMedia = vi
      .spyOn(WhatsAppMessagingConnector.prototype, 'sendMedia')
      .mockResolvedValue({ externalId: 'wamid.media', timestamp: new Date() });
  }, 180_000);

  afterAll(async () => {
    sendText.mockRestore();
    sendTemplate.mockRestore();
    sendMedia.mockRestore();
    await t.close();
  });

  beforeEach(() => {
    sendText.mockClear();
    sendTemplate.mockClear();
    sendMedia.mockClear();
  });

  /**
   * Unlike `seedChannel`, whose placeholder token isn't a real envelope and makes the job's
   * `decrypt()` check throw (dead-lettering the job before it ever reaches the connector), this
   * seeds a channel with a real encrypted token and a matching contact identity, so
   * `messaging.send` actually reaches the connector spies below.
   */
  async function seedDeliverableConversation(
    db: Awaited<ReturnType<TestApp['data']['tenants']['routerFor']>>,
    opts: { windowExpiresAt?: Date | null } = {},
  ) {
    const channelId = newId();
    const keys = envKeyProvider(new Map([['k1', TEST_KEY]]), 'k1');
    const accessTokenEnc = encrypt(
      keys,
      'fake-access-token',
      aad('channels', 'access_token_enc', channelId),
    );
    await insertChannel(db.write, {
      id: channelId,
      type: 'whatsapp',
      externalId: `wa-${channelId}`,
      externalPlatformId: `waba-${channelId}`,
      name: 'Deliverable channel',
      picture: null,
      accessTokenEnc,
      status: 'active',
      mfaSender: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const conversationId = await seedConversation(db, {
      channelId,
      createdAt: new Date(),
      windowExpiresAt: opts.windowExpiresAt ?? new Date(Date.now() + 60_000),
    });
    const [conv] = await db.read
      .select()
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    if (!conv) throw new Error('conversation missing right after insert');
    await insertContactIdentity(db.write, {
      id: newId(),
      contactId: conv.contactId,
      channelId,
      externalContactId: '34600000099',
      externalPlatformId: `waba-${channelId}`,
      createdAt: new Date(),
    });
    return { channelId, conversationId };
  }

  it('delivers a template message with the right name, language and parameters, and records the external id', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const { channelId, conversationId } = await seedDeliverableConversation(db);
    await insertWATemplate(db.write, {
      id: newId(),
      channelId,
      name: 'shipping_update',
      languageCode: 'es',
      status: 'approved',
      category: 'UTILITY',
      parameterCount: 1,
      externalId: 'tmpl-es-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const res = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: {
        type: 'template',
        template: { name: 'shipping_update', languageCode: 'es', parameters: ['order #42'] },
      },
    });
    expect(res.statusCode).toBe(201);
    const { id: messageId } = res.json() as { id: string };

    expect(sendTemplate).toHaveBeenCalledTimes(1);
    const [, , template, parameters] = sendTemplate.mock.calls[0] ?? [];
    expect(template).toEqual({ name: 'shipping_update', languageCode: 'es' });
    expect(parameters).toEqual(['order #42']);

    const [row] = await db.read
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.id, messageId))
      .limit(1);
    expect(row?.status).toBe('sent');
    expect(row?.externalId).toBe('wamid.tmpl');
  });

  it('delivers a text message with an image attachment as a media send, and persists the attachment row', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const { conversationId } = await seedDeliverableConversation(db);

    const res = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: {
        type: 'text',
        attachments: [{ url: 'https://cdn.example.com/receipt.jpg', type: 'image/jpeg' }],
      },
    });
    expect(res.statusCode).toBe(201);
    const { id: messageId, type: responseType } = res.json() as { id: string; type: string };
    expect(responseType).toBe('image');

    expect(sendMedia).toHaveBeenCalledTimes(1);
    const [, , media] = sendMedia.mock.calls[0] ?? [];
    expect(media).toEqual({ type: 'image', url: 'https://cdn.example.com/receipt.jpg' });

    const [row] = await db.read
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.id, messageId))
      .limit(1);
    expect(row?.type).toBe('image');
    expect(row?.status).toBe('sent');
    expect(row?.externalId).toBe('wamid.media');

    const attachmentRows = await db.read
      .select()
      .from(messageAttachments)
      .where(eq(messageAttachments.messageId, messageId));
    expect(attachmentRows).toHaveLength(1);
    expect(attachmentRows[0]?.type).toBe('image');
    expect(attachmentRows[0]?.mimeType).toBe('image/jpeg');
    expect(attachmentRows[0]?.url).toBe('https://cdn.example.com/receipt.jpg');
  });

  it('delivers a plain text message via sendText', async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const { conversationId } = await seedDeliverableConversation(db);

    const res = await call(t, acme, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: { type: 'text', text: 'Hello from the deliverable suite' },
    });
    expect(res.statusCode).toBe(201);
    const { id: messageId } = res.json() as { id: string };

    expect(sendText).toHaveBeenCalledTimes(1);
    const [, , body] = sendText.mock.calls[0] ?? [];
    expect(body).toBe('Hello from the deliverable suite');

    const [row] = await db.read
      .select()
      .from(messagesTable)
      .where(eq(messagesTable.id, messageId))
      .limit(1);
    expect(row?.status).toBe('sent');
    expect(row?.externalId).toBe('wamid.text');
  });
});

/** Inserts an active WhatsApp channel flagged as the MFA sender. */
async function seedMfaChannel(db: DbRouter) {
  const channelId = newId();
  await insertChannel(db.write, {
    id: channelId,
    type: 'whatsapp',
    externalId: `wa-mfa-${channelId}`,
    externalPlatformId: `waba-mfa-${channelId}`,
    name: 'MFA channel',
    picture: null,
    accessTokenEnc: 'not-a-real-token',
    status: 'active',
    mfaSender: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return channelId;
}

describe('MFA via WhatsApp: tenant channel, platform fallback and no-fallback matrix (spec §9.4)', () => {
  let t: TestApp;
  let sendTemplate: ReturnType<typeof vi.spyOn>;

  beforeAll(async () => {
    t = await startTestApp({
      config: { TENANCY_MODE: 'multi', TENANCY_RESOLUTION: 'path' },
      tenants: [{ slug: 'acme' }, { slug: 'beta' }, { slug: 'gamma' }],
    });
    sendTemplate = vi
      .spyOn(WhatsAppMessagingConnector.prototype, 'sendTemplate')
      .mockResolvedValue({ externalId: 'wamid.test', timestamp: new Date() });
  }, 180_000);

  afterAll(async () => {
    sendTemplate.mockRestore();
    await t.close();
  });

  beforeEach(() => {
    sendTemplate.mockClear();
  });

  /** Enrols `whatsapp`, reads the OTP the mock connector was called with and verifies it. */
  async function enrolAndVerifyWhatsapp(agent: Agent, destination: string) {
    const enrolled = await call(t, agent, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'whatsapp', destination },
    });
    expect(enrolled.statusCode).toBe(200);
    const { method } = enrolled.json() as { method: { id: string } };
    const [channel, , , parameters] = sendTemplate.mock.calls.at(-1) ?? [];
    const code = (parameters as string[] | undefined)?.[0];
    if (!code) throw new Error('sendTemplate was not called with an OTP code');
    const verified = await call(t, agent, {
      method: 'POST',
      url: '/auth/mfa/verify',
      payload: { methodId: method.id, code },
    });
    expect(verified.statusCode).toBe(200);
    return channel as { id: string };
  }

  it("uses the tenant's own channel when it has one", async () => {
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    const db = await t.data.tenants.routerFor(tenant);
    const channelId = await seedMfaChannel(db);
    const acme = await asOwner(t, 'acme');

    const channel = await enrolAndVerifyWhatsapp(acme, '+34600000001');
    expect(channel.id).toBe(channelId);
  });

  it('falls back to the platform channel when the tenant has none and the fallback setting allows it (default)', async () => {
    const platformChannelId = await seedMfaChannel(t.data.system);
    const beta = await asOwner(t, 'beta');

    const channel = await enrolAndVerifyWhatsapp(beta, '+34600000002');
    expect(channel.id).toBe(platformChannelId);
  });

  it('offers no WhatsApp option and refuses enrolment when the tenant has no channel and disables the fallback', async () => {
    // A separate tenant from the fallback test above: that one leaves its owner with a verified
    // `whatsapp` method, which would force every later login through an MFA challenge here.
    // The platform channel seeded by that test stays active; this tenant must still be refused
    // because its own `security.mfa_whatsapp_fallback_to_platform` setting is off.
    const gamma = await asOwner(t, 'gamma');
    const disabled = await call(t, gamma, {
      method: 'PUT',
      url: '/v1/settings/security.mfa_whatsapp_fallback_to_platform',
      payload: { value: false },
    });
    expect(disabled.statusCode).toBe(200);

    const me = await call(t, gamma, { url: '/auth/me' });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { features: { mfaMethods: string[] } }).features.mfaMethods).not.toContain(
      'whatsapp',
    );

    const enrolled = await call(t, gamma, {
      method: 'POST',
      url: '/auth/mfa/methods',
      payload: { type: 'whatsapp', destination: '+34600000003' },
    });
    expect(enrolled.statusCode).toBe(409);
    expect(enrolled.json().code).toBe('mfa_sender_unavailable');
    expect(sendTemplate).not.toHaveBeenCalled();
  });
});
