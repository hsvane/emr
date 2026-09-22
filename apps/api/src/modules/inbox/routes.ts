/**
 * Inbox routes (spec §13.5, §13.6)
 *
 * - GET /v1/inbox - List conversations with filters and cursor
 * - GET /v1/inbox/:id - Get conversation detail with messages
 * - PATCH /v1/inbox/:id - Update conversation (status, assignment)
 * - POST /v1/inbox/:id/messages - Send a message
 * - GET /v1/contacts/:id - Get contact details
 * - PATCH /v1/contacts/:id - Update contact
 * - POST /v1/contacts/:id/merge - Merge another contact into this one
 * - POST /v1/inbox/:id/translate-reply - Preview a reply translated to the contact's locale
 *
 * `?translate=<locale>` on the detail routes returns message bodies and contact notes as
 * `{ text, locale, translations }` (spec §15.4); list search also matches translations into the
 * viewer's locale and tags each result with where it matched.
 */

import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';

import { Id, Paginated, type TranslatableText } from '@mjolnir/schemas';

import {
  ConversationsListQuery,
  ConversationDetail,
  Conversation,
  Contact,
  Message,
  SendMessageBody,
  UpdateConversationBody,
  UpdateContactBody,
  MergeContactBody,
  TranslateQuery,
  TranslateReplyBody,
  TranslateReplyResult,
} from './schemas.js';
import {
  conversationCursor,
  listConversations,
  getConversation,
  sendMessage,
  updateConversation,
  markConversationRead,
  getContact,
  updateContact,
  mergeContact,
  translateReply,
} from './service.js';
import { errorResponses, ref } from '../../lib/schemas.js';

const IdParams = Type.Object({ id: Id });

/** A reply preview is a provider call: capped per user on top of the tenant window (§15.4). */
const TRANSLATE_REPLY_RATE_LIMIT = { max: 30, timeWindow: 60_000 };

type TranslatableValue = string | TranslatableText;

type ConversationStatus = 'open' | 'closed';
type MessageDirection = 'inbound' | 'outbound';
type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'location'
  | 'template'
  | 'interactive'
  | 'reaction'
  | 'unsupported';
type MessageStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';

function serializeConversation(c: {
  id: string;
  contactId: string;
  channelId: string;
  status: ConversationStatus;
  assignedToId: string | null;
  lastMessageAt: string | null;
  windowExpiresAt: string | null;
  unreadCount: number;
  searchMatch?: 'original' | 'translation';
  createdAt: string;
  updatedAt: string;
}) {
  return {
    id: c.id,
    contactId: c.contactId,
    channelId: c.channelId,
    status: c.status,
    unreadCount: c.unreadCount,
    ...(c.searchMatch ? { searchMatch: c.searchMatch } : {}),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    ...(c.assignedToId ? { assignedToId: c.assignedToId } : {}),
    ...(c.lastMessageAt ? { lastMessageAt: c.lastMessageAt } : {}),
    ...(c.windowExpiresAt ? { windowExpiresAt: c.windowExpiresAt } : {}),
  };
}

function serializeContact(c: {
  id: string;
  name: string | null;
  picture: string | null;
  sourceLocale: string | null;
  timezone: string | null;
  notes: TranslatableValue | null;
  notesLocale: string | null;
  createdAt: string;
  updatedAt: string;
}) {
  return {
    id: c.id,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    ...(c.name ? { name: c.name } : {}),
    ...(c.picture ? { picture: c.picture } : {}),
    ...(c.sourceLocale ? { sourceLocale: c.sourceLocale } : {}),
    ...(c.timezone ? { timezone: c.timezone } : {}),
    ...(c.notes ? { notes: c.notes } : {}),
    ...(c.notesLocale ? { notesLocale: c.notesLocale } : {}),
  };
}

function serializeMessage(m: {
  id: string;
  direction: MessageDirection;
  type: MessageType;
  body: TranslatableValue | null;
  bodyLocale: string | null;
  status: MessageStatus;
  createdAt: string;
  updatedAt: string;
}) {
  return {
    id: m.id,
    direction: m.direction,
    type: m.type,
    status: m.status,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
    ...(m.body ? { body: m.body } : {}),
    ...(m.bodyLocale ? { bodyLocale: m.bodyLocale } : {}),
  };
}

const inboxRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addSchema(Conversation);
  app.addSchema(ConversationDetail);
  app.addSchema(Message);
  app.addSchema(Contact);
  app.addSchema(TranslateReplyResult);

  const codec = conversationCursor(app.apiConfig.config.SECURITY_STATE_SECRET);

  // --- Conversations -------------------------------------------------------

  app.get(
    '/v1/inbox',
    {
      config: { permission: 'inbox.read' },
      schema: {
        tags: ['inbox'],
        summary: 'List conversations with filters',
        querystring: ConversationsListQuery,
        response: { 200: Paginated(ref(Conversation)), ...errorResponses },
      },
    },
    async (request) => {
      const filters: Parameters<typeof listConversations>[2] = {
        limit: request.query.limit ?? 25,
        ...(request.query.channel !== undefined ? { channel: request.query.channel } : {}),
        ...(request.query.status !== undefined ? { status: request.query.status } : {}),
        ...(request.query.assignee !== undefined ? { assignee: request.query.assignee } : {}),
        ...(request.query.unread !== undefined ? { unread: request.query.unread } : {}),
        ...(request.query.search !== undefined
          ? { search: request.query.search, searchLocale: request.ctx.locale }
          : {}),
        ...(request.query.cursor !== undefined ? { cursor: request.query.cursor } : {}),
      };

      const { items, nextCursor } = await listConversations(request.ctx.db.read, codec, filters);

      return {
        items: items.map((c) =>
          serializeConversation({
            id: c.id,
            contactId: c.contactId,
            channelId: c.channelId,
            status: c.status,
            assignedToId: c.assignedToId,
            lastMessageAt: c.lastMessageAt ? c.lastMessageAt.toISOString() : null,
            windowExpiresAt: c.windowExpiresAt ? c.windowExpiresAt.toISOString() : null,
            unreadCount: c.unreadCount,
            ...(c.searchMatch ? { searchMatch: c.searchMatch } : {}),
            createdAt: c.createdAt.toISOString(),
            updatedAt: c.updatedAt.toISOString(),
          }),
        ),
        nextCursor,
      };
    },
  );

  app.get(
    '/v1/inbox/:id',
    {
      config: { permission: 'inbox.read' },
      schema: {
        tags: ['inbox'],
        summary: 'Get conversation detail with message history',
        params: IdParams,
        querystring: TranslateQuery,
        response: { 200: ref(ConversationDetail), ...errorResponses },
      },
    },
    async (request) => {
      const translate = request.query.translate;
      const detail = await getConversation(
        request.ctx,
        request.params.id,
        translate ? { locale: translate, config: app.apiConfig.config } : undefined,
      );
      return {
        id: detail.id,
        channelId: detail.channelId,
        status: detail.status,
        unreadCount: detail.unreadCount,
        createdAt: detail.createdAt,
        updatedAt: detail.updatedAt,
        contact: serializeContact(detail.contact),
        messages: detail.messages.map(serializeMessage),
        ...(detail.assignedToId ? { assignedToId: detail.assignedToId } : {}),
        ...(detail.lastMessageAt ? { lastMessageAt: detail.lastMessageAt } : {}),
        ...(detail.windowExpiresAt ? { windowExpiresAt: detail.windowExpiresAt } : {}),
      };
    },
  );

  app.patch(
    '/v1/inbox/:id',
    {
      config: { permission: 'inbox.write' },
      schema: {
        tags: ['inbox'],
        summary: 'Update conversation status or assignment',
        params: IdParams,
        body: UpdateConversationBody,
        response: { 200: ref(Conversation), ...errorResponses },
      },
    },
    async (request) => {
      const updated = await updateConversation(request.ctx, request.params.id, request.body);
      return serializeConversation(updated);
    },
  );

  app.post(
    '/v1/inbox/:id/read',
    {
      config: { permission: 'inbox.write' },
      schema: {
        tags: ['inbox'],
        summary: 'Mark a conversation as read',
        params: IdParams,
        response: { 204: Type.Null(), ...errorResponses },
      },
    },
    async (request, reply) => {
      await markConversationRead(request.ctx, request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/v1/inbox/:id/messages',
    {
      config: { permission: 'inbox.write' },
      schema: {
        tags: ['inbox'],
        summary: 'Send a message to a conversation',
        params: IdParams,
        body: SendMessageBody,
        response: { 201: ref(Message), ...errorResponses },
      },
    },
    async (request, reply) => {
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      const message = await sendMessage(request.ctx, request.params.id, request.body, {
        rateLimitStore: app.rateLimitStore,
        config: app.apiConfig.config,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
      return reply.code(201).send(serializeMessage(message));
    },
  );

  app.post(
    '/v1/inbox/:id/translate-reply',
    {
      config: { permission: 'inbox.write', rateLimit: TRANSLATE_REPLY_RATE_LIMIT },
      schema: {
        tags: ['inbox'],
        summary: "Preview a reply translated into the contact's locale",
        params: IdParams,
        body: TranslateReplyBody,
        response: { 200: ref(TranslateReplyResult), ...errorResponses },
      },
    },
    async (request) =>
      translateReply(
        request.ctx,
        { config: app.apiConfig.config, rateLimit: app.rateLimitStore },
        request.params.id,
        request.body.text,
      ),
  );

  // --- Contacts --------------------------------------------------------

  app.get(
    '/v1/contacts/:id',
    {
      config: { permission: 'inbox.read' },
      schema: {
        tags: ['inbox'],
        summary: 'Get contact details',
        params: IdParams,
        querystring: TranslateQuery,
        response: { 200: ref(Contact), ...errorResponses },
      },
    },
    async (request) => {
      const translate = request.query.translate;
      const contact = await getContact(
        request.ctx,
        request.params.id,
        translate ? { locale: translate, config: app.apiConfig.config } : undefined,
      );
      return serializeContact(contact);
    },
  );

  app.patch(
    '/v1/contacts/:id',
    {
      config: { permission: 'inbox.write' },
      schema: {
        tags: ['inbox'],
        summary: 'Update contact information',
        params: IdParams,
        body: UpdateContactBody,
        response: { 200: ref(Contact), ...errorResponses },
      },
    },
    async (request) => {
      const updated = await updateContact(
        request.ctx,
        request.params.id,
        request.body,
        app.apiConfig.config,
      );
      return serializeContact(updated);
    },
  );

  app.post(
    '/v1/contacts/:id/merge',
    {
      config: { permission: 'inbox.write' },
      schema: {
        tags: ['inbox'],
        summary: 'Merge another contact into this one',
        params: IdParams,
        body: MergeContactBody,
        response: { 200: ref(Contact), ...errorResponses },
      },
    },
    async (request) => {
      await mergeContact(request.ctx, request.params.id, request.body.sourceContactId);
      // Return updated contact (target)
      const merged = await getContact(request.ctx, request.params.id);
      return serializeContact(merged);
    },
  );
};

export default inboxRoutes;
