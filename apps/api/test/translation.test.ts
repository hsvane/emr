/**
 * Content translation (spec §15.4, plan Stage 11): the real routes, hooks, job and the
 * `libretranslate` driver against a mock LibreTranslate on 127.0.0.1 (allow-listed because it is
 * the platform's `TRANSLATION_LIBRETRANSLATE_URL`). The mock records every request, so the
 * cache (no second provider call) and privacy (no identifiers on the wire) are asserted on the
 * wire, not on internals.
 */
import { createHmac } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { newId, type DbRouter } from '@mjolnir/db';
import {
  auditLog,
  contacts,
  contentTranslations,
  conversations,
  messages,
  users,
} from '@mjolnir/db/schema/tenant';

import { startTestApp, type TestApp } from './support/app.js';
import { anonymous, asOwner, call, inviteAndAccept, type Agent } from './support/auth.js';
import {
  insertContact,
  insertConversation,
  insertMessage,
} from '../src/modules/inbox/repository.js';
import { insertChannel, upsertChannelRoute } from '../src/modules/integrations/repository.js';

// --- mock LibreTranslate -----------------------------------------------------------------------

interface MockRequest {
  method: string;
  path: string;
  raw: string;
}

interface MockLibreTranslate {
  server: Server;
  url: string;
  requests: MockRequest[];
  /** Status codes for the next `/translate` calls (default 200). */
  failures: number[];
  translations(): MockRequest[];
}

/** Word-for-word "engine": enough to tell a translation from its source, and to translate names. */
const DICTIONARY: Record<string, Record<string, string>> = {
  en: {
    Hola: 'Hello',
    necesito: 'I need',
    ayuda: 'help',
    con: 'with',
    mi: 'my',
    pedido: 'order',
    Cliente: 'Customer',
    preferente: 'preferred',
    prefiere: 'prefers',
    llamadas: 'calls',
    tarde: 'afternoon',
    mañana: 'morning',
    Mjolnir: 'Hammer',
  },
  es: { delivery: 'entrega', arrives: 'llega', tomorrow: 'mañana', Mjolnir: 'Martillo' },
};

function translateWords(text: string, target: string): string {
  const words = DICTIONARY[target] ?? {};
  return text.replace(/\p{L}+/gu, (word) => words[word] ?? word);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function startMockLibreTranslate(): Promise<MockLibreTranslate> {
  const mock = { requests: [] as MockRequest[], failures: [] as number[] };
  const server = createServer((req, res) => {
    void (async () => {
      const raw = await readBody(req);
      mock.requests.push({ method: req.method ?? 'GET', path: req.url ?? '', raw });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/languages') {
        res.end(JSON.stringify([{ code: 'en' }, { code: 'es' }, { code: 'pt' }]));
        return;
      }
      const status = mock.failures.shift() ?? 200;
      if (status !== 200) {
        res.statusCode = status;
        res.end(JSON.stringify({ error: 'mock failure' }));
        return;
      }
      const body = JSON.parse(raw) as { q: string; source: string; target: string };
      res.end(JSON.stringify({ translatedText: translateWords(body.q, body.target) }));
    })();
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    server,
    url: `http://127.0.0.1:${port}`,
    ...mock,
    translations() {
      return mock.requests.filter((r) => r.path === '/translate');
    },
  };
}

// --- helpers -----------------------------------------------------------------------------------

const APP_SECRET = 'test-meta-app-secret';

async function tenantDb(t: TestApp, slug: string): Promise<DbRouter> {
  const tenant = await t.data.tenants.resolve({ slug });
  if (!tenant) throw new Error(`tenant ${slug} missing`);
  return t.data.tenants.routerFor(tenant);
}

async function setSetting(t: TestApp, agent: Agent, key: string, value: unknown): Promise<void> {
  const res = await call(t, agent, {
    method: 'PUT',
    url: `/v1/settings/${key}`,
    payload: { value },
  });
  expect(res.statusCode, `${key}: ${res.body}`).toBe(200);
}

async function seedChannel(db: DbRouter): Promise<string> {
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

/** A contact with a conversation on `channelId`; returns both ids. */
async function seedConversation(
  db: DbRouter,
  channelId: string,
  notes: string | null = null,
): Promise<{ contactId: string; conversationId: string }> {
  const contactId = newId();
  const at = new Date();
  await insertContact(db.write, {
    id: contactId,
    name: 'Seeded contact',
    picture: null,
    sourceLocale: 'es',
    timezone: null,
    notes,
    notesLocale: notes ? 'es' : null,
    createdAt: at,
    updatedAt: at,
  });
  const conversationId = newId();
  await insertConversation(db.write, {
    id: conversationId,
    contactId,
    channelId,
    status: 'open',
    assignedToId: null,
    lastMessageAt: at,
    windowExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
    unreadCount: 0,
    createdAt: at,
    updatedAt: at,
  });
  return { contactId, conversationId };
}

async function rowsFor(db: DbRouter, entityId: string) {
  return db.write
    .select()
    .from(contentTranslations)
    .where(eq(contentTranslations.entityId, entityId));
}

// --- the suite ---------------------------------------------------------------------------------

describe('content translation (spec §15.4)', () => {
  let t: TestApp;
  let provider: MockLibreTranslate;
  let owner: Agent;
  let reviewer: Agent;
  let reviewerId: string;
  let db: DbRouter;
  let channelId: string;

  beforeAll(async () => {
    provider = await startMockLibreTranslate();
    t = await startTestApp({
      config: {
        TENANCY_MODE: 'multi',
        TENANCY_RESOLUTION: 'path',
        META_ENABLED: true,
        META_APP_ID: 'test-meta-app-id',
        META_APP_SECRET: APP_SECRET,
        META_LOGIN_CONFIG_ID: 'test-meta-login-config',
        META_WEBHOOK_VERIFY_TOKEN: 'test-meta-verify-token',
        TRANSLATION_DEFAULT_PROVIDER: 'libretranslate',
        TRANSLATION_LIBRETRANSLATE_URL: provider.url,
      },
      tenants: [{ slug: 'acme' }],
    });
    owner = await asOwner(t, 'acme');
    const invited = await inviteAndAccept(t, owner, {
      email: 'reviewer@acme.example.com',
      roleKey: 'admin',
    });
    reviewerId = invited.id;
    reviewer = await asOwner(t, 'acme', invited);
    db = await tenantDb(t, 'acme');
    channelId = await seedChannel(db);
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    if (!tenant) throw new Error('acme missing');
    await upsertChannelRoute(t.data.system.write, {
      tenantId: tenant.id,
      externalId: `wa-${channelId}`,
      externalPlatformId: `waba-${channelId}`,
      tenantChannelId: channelId,
    });
  }, 180_000);

  afterAll(async () => {
    await t.close();
    await new Promise((done) => provider.server.close(done));
  });

  beforeEach(async () => {
    await setSetting(t, owner, 'translation.mode', 'on_demand');
    await setSetting(t, owner, 'translation.target_locales', []);
    await setSetting(t, owner, 'translation.allowed_entities', ['*']);
    await setSetting(t, owner, 'translation.glossary', {});
    provider.failures.length = 0;
  });

  it('reports translation as enabled in /auth/me when a provider and a mode are set', async () => {
    const me = await call(t, owner, { url: '/auth/me' });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({
      features: { translation: { enabled: true, mode: 'on_demand' } },
    });
  });

  it('acceptance 1: an inbound Spanish message is translated on demand once and cached for every agent', async () => {
    const from = '15550002222';
    const text = 'Hola, necesito ayuda con mi pedido de la semana pasada';
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: `wa-${channelId}`,
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                metadata: {
                  display_phone_number: '15550009999',
                  phone_number_id: `wa-${channelId}`,
                },
                contacts: [{ profile: { name: 'Lucía' }, wa_id: from }],
                messages: [
                  {
                    id: `wamid.${newId()}`,
                    from,
                    timestamp: `${Math.floor(Date.now() / 1000)}`,
                    type: 'text',
                    text: { body: text },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const signature = `sha256=${createHmac('sha256', APP_SECRET).update(body, 'utf-8').digest('hex')}`;
    const delivered = await call(t, anonymous(), {
      method: 'POST',
      url: '/webhooks/meta',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
      payload: body,
    });
    expect(delivered.statusCode).toBe(200);

    const [message] = await db.write.select().from(messages).where(eq(messages.body, text));
    if (!message) throw new Error('inbound message not stored');
    // Detection: the message is Spanish and so is the contact.
    expect(message.bodyLocale).toBe('es');
    const [conversation] = await db.write
      .select()
      .from(conversations)
      .where(eq(conversations.id, message.conversationId));
    if (!conversation) throw new Error('conversation missing');
    const [contact] = await db.write
      .select()
      .from(contacts)
      .where(eq(contacts.id, conversation.contactId));
    expect(contact?.sourceLocale).toBe('es');
    // `on_demand`: nothing was translated yet.
    expect(provider.translations()).toHaveLength(0);

    const before = await call(t, owner, { url: `/v1/inbox/${conversation.id}?translate=en` });
    expect(before.statusCode, before.body).toBe(200);
    const beforeMessage = (
      before.json() as { messages: { id: string; body: unknown }[] }
    ).messages.find((m) => m.id === message.id);
    expect(beforeMessage?.body).toEqual({ text, locale: 'es', translations: {} });

    const translated = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/message/${message.id}/body`,
      payload: { targetLocale: 'en' },
    });
    expect(translated.statusCode, translated.body).toBe(200);
    expect(translated.json()).toMatchObject({
      status: 'machine',
      stale: false,
      sourceLocale: 'es',
      targetLocale: 'en',
      provider: 'libretranslate',
    });
    expect((translated.json() as { text: string }).text).toContain('Hello, I need help');
    expect(provider.translations()).toHaveLength(1);

    // A second agent gets the cached row: no new provider call.
    const again = await call(t, reviewer, {
      method: 'POST',
      url: `/v1/translations/message/${message.id}/body`,
      payload: { targetLocale: 'en' },
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toMatchObject({ text: (translated.json() as { text: string }).text });
    expect(provider.translations()).toHaveLength(1);

    const after = await call(t, reviewer, { url: `/v1/inbox/${conversation.id}?translate=en` });
    const afterMessage = (
      after.json() as { messages: { id: string; body: unknown }[] }
    ).messages.find((m) => m.id === message.id);
    expect(afterMessage?.body).toMatchObject({
      text,
      locale: 'es',
      translations: { en: { status: 'machine', stale: false } },
    });

    // Audit: requests are recorded, the text never is.
    const audits = await db.write
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'translation.requested'), eq(auditLog.entityId, message.id)));
    expect(audits).toHaveLength(2);
    expect(JSON.stringify(audits)).not.toContain('necesito');
    expect(JSON.stringify(audits)).not.toContain('I need');

    // Acceptance 7 (privacy): no tenant, user or entity identifier ever reached the provider.
    const tenant = await t.data.tenants.resolve({ slug: 'acme' });
    const wire = JSON.stringify(provider.requests);
    for (const id of [
      tenant?.id,
      message.id,
      conversation.id,
      contact?.id,
      reviewerId,
      channelId,
    ]) {
      expect(wire).not.toContain(String(id));
    }
  });

  it('acceptance 2 and 3: eager mode translates notes, replaces machine rows on edit and keeps reviewed rows as stale', async () => {
    await setSetting(t, owner, 'translation.mode', 'eager');
    await setSetting(t, owner, 'translation.target_locales', ['en', 'es']);
    const { contactId } = await seedConversation(db, channelId);
    const calls = provider.translations().length;

    const first = 'Cliente preferente, prefiere llamadas por la tarde';
    const patched = await call(t, owner, {
      method: 'PATCH',
      url: `/v1/contacts/${contactId}`,
      payload: { notes: first },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json()).toMatchObject({ notes: first, notesLocale: 'es' });
    // One job per target locale other than the source: only English.
    let rows = await rowsFor(db, contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ targetLocale: 'en', status: 'machine', field: 'notes' });
    expect(provider.translations().length).toBe(calls + 1);
    const firstMachine = rows[0]?.text;

    // Editing the note replaces the machine translation.
    const second = 'Cliente preferente, prefiere llamadas por la mañana';
    await call(t, owner, {
      method: 'PATCH',
      url: `/v1/contacts/${contactId}`,
      payload: { notes: second },
    });
    rows = await rowsFor(db, contactId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe('machine');
    expect(rows[0]?.text).not.toBe(firstMachine);

    // A reviewer's edit shows as reviewed (acceptance 3)…
    const reviewedText = 'Preferred customer; call in the morning.';
    const review = await call(t, reviewer, {
      method: 'PUT',
      url: `/v1/translations/contact/${contactId}/notes`,
      payload: { targetLocale: 'en', text: reviewedText },
    });
    expect(review.statusCode, review.body).toBe(200);
    expect(review.json()).toMatchObject({
      status: 'reviewed',
      stale: false,
      reviewedBy: reviewerId,
    });
    // …and the original is byte-identical to what was written.
    const [stored] = await db.write.select().from(contacts).where(eq(contacts.id, contactId));
    expect(stored?.notes).toBe(second);

    // Editing the source again does not overwrite the reviewed row: it becomes stale.
    const callsBefore = provider.translations().length;
    const third = 'Cliente preferente, prefiere llamadas por la tarde y no los lunes';
    await call(t, owner, {
      method: 'PATCH',
      url: `/v1/contacts/${contactId}`,
      payload: { notes: third },
    });
    rows = await rowsFor(db, contactId);
    expect(rows[0]).toMatchObject({ status: 'reviewed', text: reviewedText });
    expect(provider.translations().length).toBe(callsBefore);
    const viewed = await call(t, owner, { url: `/v1/contacts/${contactId}?translate=en` });
    expect(viewed.json()).toMatchObject({
      notes: {
        text: third,
        translations: { en: { status: 'reviewed', stale: true, text: reviewedText } },
      },
    });

    // The review queue lists it with the current original next to it.
    const queue = await call(t, reviewer, { url: '/v1/translations/review-queue?status=stale' });
    expect(queue.statusCode, queue.body).toBe(200);
    const items = (
      queue.json() as { items: { translation: { entityId: string }; original: unknown }[] }
    ).items;
    expect(items.find((item) => item.translation.entityId === contactId)?.original).toEqual({
      text: third,
      locale: 'es',
    });

    const audits = await db.write
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'translation.reviewed'), eq(auditLog.entityId, contactId)));
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toContain('morning');
  });

  it('acceptance 4: mode off hides translation, enqueues nothing and refuses requests', async () => {
    await setSetting(t, owner, 'translation.mode', 'off');
    await setSetting(t, owner, 'translation.target_locales', ['en']);
    const me = await call(t, owner, { url: '/auth/me' });
    expect(me.json()).toMatchObject({ features: { translation: { enabled: false, mode: 'off' } } });

    const { contactId } = await seedConversation(db, channelId);
    const calls = provider.translations().length;
    await call(t, owner, {
      method: 'PATCH',
      url: `/v1/contacts/${contactId}`,
      payload: { notes: 'Cliente preferente, prefiere llamadas por la tarde' },
    });
    expect(await rowsFor(db, contactId)).toHaveLength(0);
    const refused = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/contact/${contactId}/notes`,
      payload: { targetLocale: 'en' },
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: 'translation_disabled' });
    expect(provider.translations().length).toBe(calls);
  });

  it('acceptance 5: a glossary term is never translated', async () => {
    await setSetting(t, owner, 'translation.glossary', { Mjolnir: 'Mjolnir' });
    const { contactId } = await seedConversation(
      db,
      channelId,
      'Cliente preferente de Mjolnir, prefiere llamadas por la tarde',
    );
    const res = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/contact/${contactId}/notes`,
      payload: { targetLocale: 'en' },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { text: string }).text).toContain('Mjolnir');
    expect((res.json() as { text: string }).text).not.toContain('Hammer');
    expect(provider.translations().at(-1)?.raw).not.toContain('Mjolnir');
  });

  it('acceptance 6: search finds an English message by a Spanish word of its translation and says so', async () => {
    const { conversationId } = await seedConversation(db, channelId);
    const messageId = newId();
    const at = new Date();
    await insertMessage(db.write, {
      id: messageId,
      conversationId,
      direction: 'inbound',
      type: 'text',
      body: 'The delivery arrives tomorrow',
      bodyLocale: 'en',
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    const translated = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/message/${messageId}/body`,
      payload: { targetLocale: 'es' },
    });
    expect((translated.json() as { text: string }).text).toBe('The entrega llega mañana');

    // The viewer reads Spanish.
    await db.write.update(users).set({ locale: 'es' }).where(eq(users.id, reviewerId));
    const byTranslation = await call(t, reviewer, { url: '/v1/inbox?search=entrega' });
    expect(byTranslation.statusCode, byTranslation.body).toBe(200);
    const found = (byTranslation.json() as { items: { id: string; searchMatch?: string }[] }).items;
    expect(found.find((item) => item.id === conversationId)?.searchMatch).toBe('translation');

    const byOriginal = await call(t, reviewer, { url: '/v1/inbox?search=delivery' });
    const original = (byOriginal.json() as { items: { id: string; searchMatch?: string }[] }).items;
    expect(original.find((item) => item.id === conversationId)?.searchMatch).toBe('original');
    await db.write.update(users).set({ locale: 'en' }).where(eq(users.id, reviewerId));
  });

  it('allowed_entities blocks the provider call for other entity types', async () => {
    await setSetting(t, owner, 'translation.allowed_entities', ['contact']);
    const { conversationId } = await seedConversation(db, channelId);
    const messageId = newId();
    const at = new Date();
    await insertMessage(db.write, {
      id: messageId,
      conversationId,
      direction: 'inbound',
      type: 'text',
      body: 'Hola, necesito ayuda con mi pedido',
      bodyLocale: 'es',
      payload: null,
      externalId: null,
      status: 'delivered',
      errorMessage: null,
      idempotencyKey: null,
      receivedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    const calls = provider.translations().length;
    const res = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/message/${messageId}/body`,
      payload: { targetLocale: 'en' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'translation_entity_not_allowed' });
    expect(provider.translations().length).toBe(calls);
  });

  it('a provider failure leaves no partial row, on demand and in the eager job', async () => {
    const { contactId } = await seedConversation(
      db,
      channelId,
      'Cliente preferente, prefiere llamadas por la tarde',
    );
    provider.failures.push(500);
    const res = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/contact/${contactId}/notes`,
      payload: { targetLocale: 'en' },
    });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toMatchObject({ code: 'translation_failed' });
    expect(await rowsFor(db, contactId)).toHaveLength(0);

    await setSetting(t, owner, 'translation.mode', 'eager');
    await setSetting(t, owner, 'translation.target_locales', ['en']);
    // Every attempt of the job fails (the queue's default of 5), so it dead-letters.
    provider.failures.push(500, 500, 500, 500, 500);
    await call(t, owner, {
      method: 'PATCH',
      url: `/v1/contacts/${contactId}`,
      payload: { notes: 'Cliente preferente, prefiere llamadas por la mañana' },
    });
    expect(await rowsFor(db, contactId)).toHaveLength(0);
  });

  it('refuses translations of an entity the caller cannot read', async () => {
    const { contactId } = await seedConversation(
      db,
      channelId,
      'Cliente preferente, prefiere llamadas por la tarde',
    );
    const role = await call(t, owner, {
      method: 'POST',
      url: '/v1/roles',
      payload: { key: 'no_inbox', name: 'No inbox', permissions: ['users.read'] },
    });
    expect(role.statusCode, role.body).toBe(201);
    const viewer = await inviteAndAccept(t, owner, {
      email: 'viewer@acme.example.com',
      roleKey: 'no_inbox',
    });
    const agent = await asOwner(t, 'acme', viewer);
    const res = await call(t, agent, {
      method: 'POST',
      url: `/v1/translations/contact/${contactId}/notes`,
      payload: { targetLocale: 'en' },
    });
    expect([403, 404]).toContain(res.statusCode);
    expect(await rowsFor(db, contactId)).toHaveLength(0);
  });

  it('translates a reply preview and keeps the agent text as the reviewed translation of the sent body', async () => {
    const { conversationId } = await seedConversation(db, channelId);
    const preview = await call(t, owner, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/translate-reply`,
      payload: { text: 'The delivery arrives tomorrow' },
    });
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toEqual({
      text: 'The entrega llega mañana',
      sourceLocale: 'en',
      targetLocale: 'es',
    });

    const sent = await call(t, owner, {
      method: 'POST',
      url: `/v1/inbox/${conversationId}/messages`,
      payload: {
        type: 'text',
        text: 'The entrega llega mañana',
        original: { text: 'The delivery arrives tomorrow', locale: 'en' },
      },
    });
    expect(sent.statusCode, sent.body).toBe(201);
    const messageId = (sent.json() as { id: string }).id;
    const [stored] = await db.write.select().from(messages).where(eq(messages.id, messageId));
    expect(stored).toMatchObject({ body: 'The entrega llega mañana', bodyLocale: 'es' });
    const rows = await rowsFor(db, messageId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      targetLocale: 'en',
      status: 'reviewed',
      text: 'The delivery arrives tomorrow',
      provider: 'human',
    });
  });
});

describe('content translation with no platform provider (acceptance 4)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startTestApp({ config: { TRANSLATION_DEFAULT_PROVIDER: 'none' } });
  }, 180_000);

  afterAll(async () => {
    await t.close();
  });

  it('behaves like mode off when the tenant has no override', async () => {
    const owner = await asOwner(t);
    const me = await call(t, owner, { url: '/auth/me' });
    expect(me.json()).toMatchObject({
      features: { translation: { enabled: false, mode: 'on_demand' } },
    });
    const put = await call(t, owner, {
      method: 'PUT',
      url: '/v1/settings/translation.mode',
      payload: { value: 'eager' },
    });
    expect(put.statusCode).toBe(200);
    const health = await call(t, owner, { method: 'POST', url: '/v1/translations/health' });
    expect(health.json()).toEqual({ provider: 'none', ok: false, supportedLocales: [] });
    const unknown = await call(t, owner, {
      method: 'POST',
      url: `/v1/translations/contact/${newId()}/notes`,
      payload: { targetLocale: 'es' },
    });
    expect(unknown.statusCode).toBe(404);
  });
});
