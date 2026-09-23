/**
 * Inbox and conversations service (spec §13.5, §13.6)
 *
 * - List conversations with filters and cursor pagination
 * - Get conversation details with message history
 * - Send messages with window/template validation
 * - Manage conversation status and assignments
 * - Contact management and merging
 */

import { and, eq, gte, lte } from 'drizzle-orm';

import type { MjolnirConfig } from '@mjolnir/config';
import type { Db } from '@mjolnir/db';
import { newId, sourceHash } from '@mjolnir/db';
import {
  conversations,
  contacts,
  contactIdentities,
  messages,
  channels,
} from '@mjolnir/db/schema/tenant';

import {
  conversationsMatchingOriginal,
  getConversationById,
  getContactById,
  getConversationMessages,
  getWATemplates,
  insertMessage,
  insertMessageAttachments,
  listConversationsPage,
  updateConversationStatus,
  updateConversationAssignment,
  type ConversationFilters,
  type ConversationRow,
  type MessageRow,
  type MessageAttachmentRow,
} from './repository.js';
import type { RequestContext } from '../../lib/context.js';
import type { CursorCodec, CursorPayload } from '../../lib/cursor.js';
import { cursorCodec } from '../../lib/cursor.js';
import { AppError } from '../../lib/problem.js';
import type { RateLimitStore } from '../../stores/rate-limit-store.js';
import { afterTranslatableWrite, detectSourceLocale } from '../translations/hooks.js';
import { upsertTranslation } from '../translations/repository.js';
import {
  previewTranslation,
  translatableTexts,
  type TranslationDeps,
} from '../translations/service.js';

/** `Idempotency-Key` replays are served from here for 24 h (spec §10.3). */
const IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60;
const OUTBOUND_RATE_LIMIT_WINDOW_MS = 1000;

const outboundRateLimitSetting = (channelType: 'whatsapp' | 'facebook' | 'instagram') =>
  channelType === 'whatsapp'
    ? 'messaging.outbound_rate_limit_whatsapp'
    : 'messaging.outbound_rate_limit_messenger';

interface ConversationCursor extends CursorPayload {
  createdAt: string;
  id: string;
}

const isConversationCursor = (value: unknown): value is ConversationCursor =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as ConversationCursor).createdAt === 'string' &&
  typeof (value as ConversationCursor).id === 'string' &&
  !Number.isNaN(Date.parse((value as ConversationCursor).createdAt));

export function conversationCursor(secret: string): CursorCodec {
  return cursorCodec(secret, 'inbox');
}

/**
 * List conversations for current tenant with filtering.
 * Filters: channel, status, assignee, search over message bodies, cursor pagination.
 */
export async function listConversations(
  db: Db,
  codec: CursorCodec,
  filters: {
    channel?: string;
    status?: 'open' | 'closed';
    assignee?: string;
    unread?: boolean;
    search?: string;
    /** The viewer's locale: search also matches message translations into it (§15.4). */
    searchLocale?: string;
    cursor?: string;
    limit?: number;
  },
): Promise<{
  items: (ConversationRow & { searchMatch?: 'original' | 'translation' })[];
  nextCursor: string | null;
}> {
  const limit = filters.limit ?? 25;
  const repoFilters: ConversationFilters = {};
  if (filters.channel !== undefined) repoFilters.channel = filters.channel;
  if (filters.status !== undefined) repoFilters.status = filters.status;
  if (filters.assignee !== undefined) {
    repoFilters.assignee = filters.assignee === 'unassigned' ? null : filters.assignee;
  }
  if (filters.unread !== undefined) repoFilters.unread = filters.unread;
  if (filters.search !== undefined) repoFilters.search = filters.search;
  if (filters.search !== undefined && filters.searchLocale !== undefined) {
    repoFilters.searchLocale = filters.searchLocale;
  }

  const after =
    filters.cursor !== undefined ? codec.decode(filters.cursor, isConversationCursor) : undefined;

  const rows = await listConversationsPage(db, repoFilters, {
    limit,
    ...(after ? { after: { createdAt: new Date(after.createdAt), id: after.id } } : {}),
  });

  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > limit && last
      ? codec.encode({ createdAt: last.createdAt.toISOString(), id: last.id })
      : null;
  if (filters.search === undefined) return { items: page, nextCursor };
  const originals = await conversationsMatchingOriginal(
    db,
    page.map((row) => row.id),
    filters.search,
  );
  const items = page.map((row) => ({
    ...row,
    searchMatch: originals.has(row.id) ? ('original' as const) : ('translation' as const),
  }));
  return { items, nextCursor };
}

/**
 * Get conversation details with full message history.
 */
export async function getConversation(
  ctx: RequestContext,
  conversationId: string,
  translate?: { locale: string; config: MjolnirConfig },
) {
  const conv = await getConversationById(ctx.db.read, conversationId);
  if (!conv) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Conversation not found' });
  }

  // Load contact details
  const contact = await getContactById(ctx.db.read, conv.contactId);
  if (!contact) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Contact not found' });
  }

  // Load messages
  const msgRows = await getConversationMessages(ctx.db.read, conversationId);
  const bodies = translate
    ? await translatableTexts(
        ctx,
        translate.config,
        'message',
        'body',
        msgRows.map((m) => ({ id: m.id, text: m.body, locale: m.bodyLocale })),
        translate.locale,
      )
    : undefined;
  const notes = translate
    ? await translatableTexts(
        ctx,
        translate.config,
        'contact',
        'notes',
        [{ id: contact.id, text: contact.notes, locale: contact.notesLocale }],
        translate.locale,
      )
    : undefined;
  const messages = msgRows.map((m) => ({
    id: m.id,
    conversationId: m.conversationId,
    direction: m.direction,
    type: m.type,
    body: bodies?.get(m.id) ?? m.body,
    bodyLocale: m.bodyLocale,
    status: m.status,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
  }));

  return {
    id: conv.id,
    contactId: conv.contactId,
    channelId: conv.channelId,
    contact: {
      id: contact.id,
      name: contact.name,
      picture: contact.picture,
      sourceLocale: contact.sourceLocale,
      timezone: contact.timezone,
      notes: notes?.get(contact.id) ?? contact.notes,
      notesLocale: contact.notesLocale,
      createdAt: contact.createdAt.toISOString(),
      updatedAt: contact.updatedAt.toISOString(),
    },
    status: conv.status,
    assignedToId: conv.assignedToId,
    lastMessageAt: conv.lastMessageAt?.toISOString() ?? null,
    windowExpiresAt: conv.windowExpiresAt?.toISOString() ?? null,
    unreadCount: conv.unreadCount,
    messages,
    createdAt: conv.createdAt.toISOString(),
    updatedAt: conv.updatedAt.toISOString(),
  };
}

function serializeSentMessage(msgRow: MessageRow) {
  return {
    id: msgRow.id,
    conversationId: msgRow.conversationId,
    direction: msgRow.direction,
    type: msgRow.type,
    body: msgRow.body,
    bodyLocale: msgRow.bodyLocale,
    status: msgRow.status,
    createdAt: msgRow.createdAt.toISOString(),
    updatedAt: msgRow.updatedAt.toISOString(),
  };
}

/** Maps an attachment's MIME type to the `messages.type` / `message_attachments.type` category. */
function attachmentCategory(mimeType: string): 'image' | 'video' | 'audio' | 'document' {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'document';
}

/**
 * Send a message to a conversation.
 * Validates customer service window and template requirements for WhatsApp.
 */
export async function sendMessage(
  ctx: RequestContext,
  conversationId: string,
  message: {
    type: 'text' | 'template';
    text?: string;
    template?: { name: string; languageCode: string; parameters: string[] };
    attachments?: Array<{ url: string; type: string }>;
    original?: { text: string; locale: string };
  },
  opts: { rateLimitStore: RateLimitStore; config: MjolnirConfig; idempotencyKey?: string },
) {
  const idempotencyCacheKey = opts.idempotencyKey
    ? `messaging:idempotency:${opts.idempotencyKey}`
    : null;
  if (idempotencyCacheKey) {
    const replayed =
      await ctx.cache.get<ReturnType<typeof serializeSentMessage>>(idempotencyCacheKey);
    if (replayed) return replayed;
  }

  // Load conversation and channel
  const conv = await getConversationById(ctx.db.read, conversationId);
  if (!conv) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Conversation not found' });
  }

  // For WhatsApp, validate customer service window
  const [channel] = await ctx.db.read
    .select()
    .from(channels)
    .where(eq(channels.id, conv.channelId))
    .limit(1);

  if (!channel) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Channel not found' });
  }

  const rateLimitSetting = outboundRateLimitSetting(channel.type);
  const rateLimitMax = await ctx.settings.get<number>(rateLimitSetting);
  const rateLimit = await opts.rateLimitStore.hit(
    `messaging:outbound:${ctx.tenant.id}:${channel.type}`,
    OUTBOUND_RATE_LIMIT_WINDOW_MS,
    rateLimitMax,
  );
  if (!rateLimit.allowed) {
    throw new AppError({
      status: 429,
      code: 'rate_limited',
      detail: 'Outbound message rate limit exceeded for this channel',
    });
  }

  if (channel.type === 'whatsapp') {
    // Check if window is still open
    const now = new Date();
    if (conv.windowExpiresAt && now > conv.windowExpiresAt && message.type !== 'template') {
      throw new AppError({
        status: 422,
        code: 'window_closed',
        detail: 'Customer service window is closed; template required',
      });
    }

    // If template, validate it exists and parameter count matches
    if (message.type === 'template' && message.template) {
      if (!message.template || typeof message.template !== 'object') {
        throw new AppError({
          status: 400,
          code: 'invalid_template',
          detail: 'Message template is required and must be an object',
        });
      }

      const templates = await getWATemplates(ctx.db.read, channel.id);
      const msgTemplate = message.template;
      const template = templates.find(
        (t) => t.name === msgTemplate.name && t.languageCode === msgTemplate.languageCode,
      );
      if (!template) {
        throw new AppError({
          status: 422,
          code: 'template_not_found',
          detail: `Template ${msgTemplate.name} not found`,
        });
      }
      if (template.parameterCount !== message.template.parameters?.length) {
        throw new AppError({
          status: 422,
          code: 'template_params_mismatch',
          detail: `Template expects ${template.parameterCount} parameters, got ${message.template.parameters?.length}`,
        });
      }
    }
  }

  // Create message in database. A text message carrying attachments is stored as a media
  // message (type derived from the first attachment) so the send job's media branch applies.
  const attachments = message.attachments ?? [];
  const firstAttachment = attachments[0];
  const msgType =
    message.type === 'text' && firstAttachment
      ? attachmentCategory(firstAttachment.type)
      : message.type;

  // A translated reply is in the contact's locale; otherwise the agent's, unless detection disagrees.
  const contact = message.original ? await getContactById(ctx.db.read, conv.contactId) : null;
  const bodyLocale = message.text
    ? message.original
      ? (contact?.sourceLocale ?? null)
      : (await detectSourceLocale(ctx, opts.config, message.text)).locale
    : null;

  const msgId = newId();
  const msgRow: MessageRow = {
    id: msgId,
    conversationId,
    direction: 'outbound',
    type: msgType,
    body: message.text ?? null,
    bodyLocale,
    payload: message,
    externalId: null,
    status: 'queued',
    errorMessage: null,
    idempotencyKey: newId(),
    receivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const attachmentRows: MessageAttachmentRow[] = attachments.map((a) => ({
    id: newId(),
    messageId: msgId,
    type: attachmentCategory(a.type),
    mimeType: a.type,
    size: null,
    url: a.url,
    createdAt: new Date(),
  }));

  await ctx.db.transaction(async (tx) => {
    await insertMessage(tx, msgRow);
    if (attachmentRows.length > 0) {
      await insertMessageAttachments(tx, attachmentRows);
    }
    // The agent's own words, kept as written: the reviewed translation of the sent body into the
    // agent's locale, so agents keep reading their reply as they typed it (spec §15.4).
    if (message.original && msgRow.body && bodyLocale && message.original.locale !== bodyLocale) {
      await upsertTranslation(
        tx,
        {
          entityType: 'message',
          entityId: msgId,
          field: 'body',
          targetLocale: message.original.locale,
          sourceLocale: bodyLocale,
          sourceHash: sourceHash(msgRow.body),
          text: message.original.text,
          provider: 'human',
          status: 'reviewed',
          reviewedBy: ctx.principal.kind === 'user' ? ctx.principal.id : null,
          reviewedAt: msgRow.createdAt,
        },
        msgRow.createdAt,
      );
    }

    // Enqueue the send job
    await ctx.jobs.enqueue('messaging.send', {
      tenantId: ctx.tenant.id,
      conversationId,
      messageId: msgId,
    });

    // Audit the send
    await ctx.audit({
      action: 'message.send',
      entityType: 'message',
      entityId: msgId,
      after: { type: msgType, conversationId },
    });
  });

  if (msgRow.body) {
    await afterTranslatableWrite(ctx, opts.config, {
      entityType: 'message',
      entityId: msgId,
      field: 'body',
      sourceLocale: bodyLocale,
    });
  }

  const serialized = serializeSentMessage(msgRow);
  if (idempotencyCacheKey) {
    await ctx.cache.set(idempotencyCacheKey, serialized, IDEMPOTENCY_TTL_SECONDS);
  }
  return serialized;
}

/**
 * Update conversation status (open/closed) and/or assignment.
 */
export async function updateConversation(
  ctx: RequestContext,
  conversationId: string,
  updates: {
    status?: 'open' | 'closed';
    assignedToId?: string | null;
  },
) {
  const conv = await getConversationById(ctx.db.read, conversationId);
  if (!conv) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Conversation not found' });
  }

  const before = {
    status: conv.status,
    assignedToId: conv.assignedToId,
  };

  await ctx.db.transaction(async (tx) => {
    if (updates.status !== undefined) {
      await updateConversationStatus(tx, conversationId, updates.status);
    }
    if (updates.assignedToId !== undefined) {
      await updateConversationAssignment(tx, conversationId, updates.assignedToId);
    }

    await ctx.audit({
      action: 'conversation.update',
      entityType: 'conversation',
      entityId: conversationId,
      before,
      after: {
        status: updates.status ?? before.status,
        assignedToId: updates.assignedToId ?? before.assignedToId,
      },
    });
  });

  // Return updated conversation
  const updated = await getConversationById(ctx.db.read, conversationId);
  if (!updated) {
    throw new AppError({ status: 404, code: 'not_found' });
  }

  return {
    id: updated.id,
    contactId: updated.contactId,
    channelId: updated.channelId,
    status: updated.status,
    assignedToId: updated.assignedToId,
    lastMessageAt: updated.lastMessageAt?.toISOString() ?? null,
    windowExpiresAt: updated.windowExpiresAt?.toISOString() ?? null,
    unreadCount: updated.unreadCount,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

/**
 * Get contact details by ID.
 */
export async function getContact(
  ctx: RequestContext,
  contactId: string,
  translate?: { locale: string; config: MjolnirConfig },
) {
  const contact = await getContactById(ctx.db.read, contactId);
  if (!contact) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Contact not found' });
  }
  const notes = translate
    ? await translatableTexts(
        ctx,
        translate.config,
        'contact',
        'notes',
        [{ id: contact.id, text: contact.notes, locale: contact.notesLocale }],
        translate.locale,
      )
    : undefined;

  return {
    id: contact.id,
    name: contact.name,
    picture: contact.picture,
    sourceLocale: contact.sourceLocale,
    timezone: contact.timezone,
    notes: notes?.get(contact.id) ?? contact.notes,
    notesLocale: contact.notesLocale,
    createdAt: contact.createdAt.toISOString(),
    updatedAt: contact.updatedAt.toISOString(),
  };
}

/**
 * Update contact information.
 */
export async function updateContact(
  ctx: RequestContext,
  contactId: string,
  updates: {
    name?: string;
    sourceLocale?: string;
    timezone?: string;
    notes?: string;
  },
  config: MjolnirConfig,
) {
  const contact = await getContactById(ctx.db.read, contactId);
  if (!contact) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Contact not found' });
  }

  const before = {
    name: contact.name,
    sourceLocale: contact.sourceLocale,
    timezone: contact.timezone,
    notes: contact.notes,
  };

  const notesChanged = updates.notes !== undefined && updates.notes !== contact.notes;
  const notesLocale = notesChanged
    ? (await detectSourceLocale(ctx, config, updates.notes)).locale
    : contact.notesLocale;

  await ctx.db.transaction(async (tx) => {
    if (Object.keys(updates).length > 0) {
      const updateData: Record<string, unknown> = { updatedAt: new Date() };
      if (updates.name !== undefined) updateData.name = updates.name;
      if (updates.sourceLocale !== undefined) updateData.sourceLocale = updates.sourceLocale;
      if (updates.timezone !== undefined) updateData.timezone = updates.timezone;
      if (updates.notes !== undefined) updateData.notes = updates.notes;
      if (notesChanged) updateData.notesLocale = updates.notes ? notesLocale : null;

      await tx.update(contacts).set(updateData).where(eq(contacts.id, contactId));
    }

    await ctx.audit({
      action: 'contact.update',
      entityType: 'contact',
      entityId: contactId,
      before,
      after: {
        name: updates.name ?? before.name,
        sourceLocale: updates.sourceLocale ?? before.sourceLocale,
        timezone: updates.timezone ?? before.timezone,
        notes: updates.notes ?? before.notes,
      },
    });
  });

  if (notesChanged && updates.notes) {
    await afterTranslatableWrite(ctx, config, {
      entityType: 'contact',
      entityId: contactId,
      field: 'notes',
      sourceLocale: notesLocale,
    });
  }

  // Read-after-write: the replica may not have the update yet (§7.3).
  const updated = await getContactById(ctx.db.write, contactId);
  if (!updated) {
    throw new AppError({ status: 404, code: 'not_found' });
  }

  return {
    id: updated.id,
    name: updated.name,
    picture: updated.picture,
    sourceLocale: updated.sourceLocale,
    timezone: updated.timezone,
    notes: updated.notes,
    notesLocale: updated.notesLocale,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

/**
 * Merge another contact into this one.
 * Moves all conversations and identities from source to target contact.
 */
export async function mergeContact(
  ctx: RequestContext,
  targetContactId: string,
  sourceContactId: string,
) {
  const target = await getContactById(ctx.db.read, targetContactId);
  const source = await getContactById(ctx.db.read, sourceContactId);

  if (!target) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Target contact not found' });
  }
  if (!source) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Source contact not found' });
  }

  await ctx.db.transaction(async (tx) => {
    // Move conversations from source to target
    await tx
      .update(conversations)
      .set({ contactId: targetContactId })
      .where(eq(conversations.contactId, sourceContactId));

    // Move identities from source to target
    await tx
      .update(contactIdentities)
      .set({ contactId: targetContactId })
      .where(eq(contactIdentities.contactId, sourceContactId));

    // Delete source contact
    await tx.delete(contacts).where(eq(contacts.id, sourceContactId));

    await ctx.audit({
      action: 'contact.merge',
      entityType: 'contact',
      entityId: targetContactId,
      after: {
        targetId: targetContactId,
        sourceId: sourceContactId,
      },
    });
  });
}

/**
 * Mark conversation as read (clear unread message count).
 */
export async function markConversationRead(ctx: RequestContext, conversationId: string) {
  const conv = await getConversationById(ctx.db.read, conversationId);
  if (!conv) {
    throw new AppError({ status: 404, code: 'not_found', detail: 'Conversation not found' });
  }

  await ctx.db.transaction(async (tx) => {
    // Update conversation unread count
    await tx
      .update(conversations)
      .set({ unreadCount: 0, updatedAt: new Date() })
      .where(eq(conversations.id, conversationId));

    // Mark all inbound messages as read
    await tx
      .update(messages)
      .set({ status: 'read', updatedAt: new Date() })
      .where(and(eq(messages.conversationId, conversationId), eq(messages.direction, 'inbound')));

    await ctx.audit({
      action: 'conversation.mark_read',
      entityType: 'conversation',
      entityId: conversationId,
    });
  });
}

/**
 * Build the CSV for a conversation export (scheduled task, spec §12.6).
 * Parameters: from, to (ISO 8601 timestamps), optional channelId.
 */
export async function exportConversations(
  ctx: RequestContext,
  params: {
    from: string;
    to: string;
    channelId?: string;
  },
): Promise<{ csv: Buffer; rowCount: number }> {
  const fromDate = new Date(params.from);
  const toDate = new Date(params.to);

  if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
    throw new AppError({ status: 400, code: 'invalid_request', detail: 'Invalid date format' });
  }

  if (fromDate >= toDate) {
    throw new AppError({
      status: 400,
      code: 'invalid_request',
      detail: 'from must be before to',
    });
  }

  // Query conversations in date range
  const convRows = await ctx.db.read
    .select()
    .from(conversations)
    .where(
      and(
        gte(conversations.createdAt, fromDate),
        lte(conversations.createdAt, toDate),
        ...(params.channelId ? [eq(conversations.channelId, params.channelId)] : []),
      ),
    );

  // Generate CSV
  const csvRows: string[] = ['ID,Contact,Channel,Status,Created,LastMessage'];
  for (const conv of convRows) {
    const contact = await getContactById(ctx.db.read, conv.contactId);
    const contactName = contact?.name || 'Unknown';
    const lastMsg = conv.lastMessageAt?.toISOString() || '';
    csvRows.push(
      `"${conv.id}","${contactName}","${conv.channelId}","${conv.status}","${conv.createdAt.toISOString()}","${lastMsg}"`,
    );
  }
  const csv = Buffer.from(csvRows.join('\n') + '\n', 'utf-8');

  return { csv, rowCount: convRows.length };
}

/**
 * Preview of the composer's "translate my reply to the contact's locale" (spec §15.4): the agent's
 * text translated from the agent's locale (or its detected language) into the contact's.
 */
export async function translateReply(
  ctx: RequestContext,
  deps: TranslationDeps,
  conversationId: string,
  text: string,
) {
  const conv = await getConversationById(ctx.db.read, conversationId);
  if (!conv)
    throw new AppError({ status: 404, code: 'not_found', detail: 'Conversation not found' });
  const contact = await getContactById(ctx.db.read, conv.contactId);
  if (!contact) throw new AppError({ status: 404, code: 'not_found', detail: 'Contact not found' });
  if (!contact.sourceLocale) {
    throw new AppError({
      status: 422,
      code: 'translation_not_needed',
      detail: 'contact_locale_unknown',
    });
  }
  const source = await detectSourceLocale(ctx, deps.config, text);
  return previewTranslation(ctx, deps, {
    text,
    sourceLocale: source.locale,
    targetLocale: contact.sourceLocale,
    entityType: 'message',
    audit: { entityType: 'conversation', entityId: conversationId },
  });
}
