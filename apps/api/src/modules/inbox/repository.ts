/**
 * Inbox, conversations, contacts and messages data access (spec §7.5, §7.6)
 */

import { and, desc, eq, gt, inArray, isNull, lt, or } from 'drizzle-orm';

import { registerTranslatable, type Db } from '@mjolnir/db';
import {
  conversations,
  contacts,
  contactIdentities,
  messages,
  messageAttachments,
  waTemplates,
} from '@mjolnir/db/schema/tenant';
import { ilike } from '@mjolnir/db/sql';

import { entityIdsMatching } from '../translations/repository.js';

/**
 * The inbox's translatable free text (spec §15.4): message bodies and contact notes. Reading
 * either needs `inbox.read`, which the translation routes check before revealing a translation.
 */
export const messageBodyTranslatable = registerTranslatable({
  entityType: 'message',
  field: 'body',
  table: messages,
  id: messages.id,
  text: messages.body,
  locale: messages.bodyLocale,
  changedAt: messages.updatedAt,
  readPermission: 'inbox.read',
});

export const contactNotesTranslatable = registerTranslatable({
  entityType: 'contact',
  field: 'notes',
  table: contacts,
  id: contacts.id,
  text: contacts.notes,
  locale: contacts.notesLocale,
  changedAt: contacts.updatedAt,
  readPermission: 'inbox.read',
});

export type ConversationRow = typeof conversations.$inferSelect;
export type ContactRow = typeof contacts.$inferSelect;
export type ContactIdentityRow = typeof contactIdentities.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type MessageAttachmentRow = typeof messageAttachments.$inferSelect;
export type WATemplateRow = typeof waTemplates.$inferSelect;

/** Escapes the LIKE wildcards of a user-supplied search term. */
const escapeLike = (value: string) => value.replace(/[%_\\]/g, '\\$&');

export interface ConversationFilters {
  channel?: string;
  status?: 'open' | 'closed';
  /** `null` means "unassigned". */
  assignee?: string | null;
  /** Only conversations with a non-zero `unread_count`. */
  unread?: boolean;
  /** Matched against message bodies in the conversation (spec plan §7 stage 7). */
  search?: string;
  /**
   * With `search`: also match the stored translations of message bodies into this locale — the
   * viewer's — so a Spanish reader finds an English message by a Spanish word (spec §15.4).
   */
  searchLocale?: string;
}

export interface ConversationPage {
  /** Exclusive: rows strictly before `(createdAt, id)` in the `createdAt desc, id desc` order. */
  after?: { createdAt: Date; id: string };
  limit: number;
}

/**
 * List conversations with filters, keyset-paginated newest first. Returns up to `limit + 1` rows
 * so the caller knows whether a next page exists (mirrors `audit/repository.ts#listAuditEntries`).
 *
 * `search` matches message bodies (`LIKE` on normalized text; translation-aware search arrives in
 * Stage 11), via a subquery over `messages` rather than a join, so the `limit`/keyset pagination
 * above still operates on distinct conversations.
 */
export async function listConversationsPage(
  db: Db,
  filters: ConversationFilters,
  page: ConversationPage,
): Promise<ConversationRow[]> {
  const conditions = [
    filters.channel !== undefined ? eq(conversations.channelId, filters.channel) : undefined,
    filters.status !== undefined ? eq(conversations.status, filters.status) : undefined,
    filters.assignee !== undefined
      ? filters.assignee === null
        ? isNull(conversations.assignedToId)
        : eq(conversations.assignedToId, filters.assignee)
      : undefined,
    filters.unread ? gt(conversations.unreadCount, 0) : undefined,
    filters.search !== undefined
      ? inArray(
          conversations.id,
          db
            .select({ id: messages.conversationId })
            .from(messages)
            .where(
              or(
                ilike(messages.body, `%${escapeLike(filters.search)}%`),
                filters.searchLocale !== undefined
                  ? inArray(
                      messages.id,
                      entityIdsMatching(
                        db,
                        'message',
                        'body',
                        filters.searchLocale,
                        filters.search,
                      ),
                    )
                  : undefined,
              ),
            ),
        )
      : undefined,
    page.after !== undefined
      ? or(
          lt(conversations.createdAt, page.after.createdAt),
          and(
            eq(conversations.createdAt, page.after.createdAt),
            lt(conversations.id, page.after.id),
          ),
        )
      : undefined,
  ];
  return db
    .select()
    .from(conversations)
    .where(and(...conditions))
    .orderBy(desc(conversations.createdAt), desc(conversations.id))
    .limit(page.limit + 1);
}

/**
 * Get a conversation by ID.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getConversationById(db: Db, id: string): Promise<ConversationRow | null> {
  const [row] = await db.select().from(conversations).where(eq(conversations.id, id)).limit(1);
  return row ?? null;
}

/**
 * Get a contact by ID.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getContactById(db: Db, id: string): Promise<ContactRow | null> {
  const [row] = await db.select().from(contacts).where(eq(contacts.id, id)).limit(1);
  return row ?? null;
}

/**
 * Get contact identities (phone numbers, PSIDs, etc.) for a contact.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getContactIdentities(
  db: Db,
  contactId: string,
): Promise<ContactIdentityRow[]> {
  return db
    .select()
    .from(contactIdentities)
    .where(eq(contactIdentities.contactId, contactId))
    .orderBy(desc(contactIdentities.createdAt));
}

/**
 * Get messages in a conversation.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getConversationMessages(
  db: Db,
  conversationId: string,
  limit = 100,
): Promise<MessageRow[]> {
  return db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt))
    .limit(limit);
}

/**
 * Get message attachments.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getMessageAttachments(
  db: Db,
  messageId: string,
): Promise<MessageAttachmentRow[]> {
  return db.select().from(messageAttachments).where(eq(messageAttachments.messageId, messageId));
}

/**
 * Create a new conversation.
 */
export async function insertConversation(db: Db, row: ConversationRow): Promise<ConversationRow> {
  await db.insert(conversations).values(row);
  return row;
}

/**
 * Create a new contact.
 */
export async function insertContact(db: Db, row: ContactRow): Promise<ContactRow> {
  await db.insert(contacts).values(row);
  return row;
}

/**
 * Create a contact identity (phone number, PSID, IGSID).
 */
export async function insertContactIdentity(
  db: Db,
  row: ContactIdentityRow,
): Promise<ContactIdentityRow> {
  await db.insert(contactIdentities).values(row);
  return row;
}

/**
 * Get or create contact identity by external ID (phone, PSID, IGSID).
 * Returns existing or creates new.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function upsertContactIdentity(
  db: Db,
  channelId: string,
  externalContactId: string,
  contactId: string,
): Promise<ContactIdentityRow> {
  // Check if exists
  const [existing] = await db
    .select()
    .from(contactIdentities)
    .where(
      and(
        eq(contactIdentities.channelId, channelId),
        eq(contactIdentities.externalContactId, externalContactId),
      ),
    )
    .limit(1);

  if (existing) {
    return existing;
  }

  // Create new
  const row: ContactIdentityRow = {
    id: '', // Will be assigned by caller (typically newId())
    contactId,
    channelId,
    externalContactId,
    externalPlatformId: '', // Empty string as fallback when not provided
    createdAt: new Date(),
  };
  await db.insert(contactIdentities).values(row);
  return row;
}

/**
 * Insert a message.
 */
export async function insertMessage(db: Db, row: MessageRow): Promise<MessageRow> {
  await db.insert(messages).values(row);
  return row;
}

/**
 * Insert message attachments.
 */
export async function insertMessageAttachments(
  db: Db,
  rows: MessageAttachmentRow[],
): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(messageAttachments).values(rows);
}

/**
 * Update message status.
 */
export async function updateMessageStatus(
  db: Db,
  messageId: string,
  status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed',
  errorMessage?: string,
): Promise<void> {
  await db
    .update(messages)
    .set({
      status,
      errorMessage: errorMessage ?? null,
      updatedAt: new Date(),
    })
    .where(eq(messages.id, messageId));
}

/**
 * Update conversation status.
 */
export async function updateConversationStatus(
  db: Db,
  conversationId: string,
  status: 'open' | 'closed',
): Promise<void> {
  await db
    .update(conversations)
    .set({ status, updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
}

/**
 * Update conversation assignment.
 */
export async function updateConversationAssignment(
  db: Db,
  conversationId: string,
  assignedToId: string | null,
): Promise<void> {
  await db
    .update(conversations)
    .set({ assignedToId, updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
}

/**
 * Insert a WhatsApp template.
 */
export async function insertWATemplate(db: Db, row: WATemplateRow): Promise<WATemplateRow> {
  await db.insert(waTemplates).values(row);
  return row;
}

/**
 * Get WhatsApp templates for a channel.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getWATemplates(db: Db, channelId: string): Promise<WATemplateRow[]> {
  return db
    .select()
    .from(waTemplates)
    .where(eq(waTemplates.channelId, channelId))
    .orderBy(desc(waTemplates.createdAt));
}

/**
 * Find a template by its unique (channel, name, language) key.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getWATemplateByName(
  db: Db,
  channelId: string,
  name: string,
  languageCode: string,
): Promise<WATemplateRow | undefined> {
  const [row] = await db
    .select()
    .from(waTemplates)
    .where(
      and(
        eq(waTemplates.channelId, channelId),
        eq(waTemplates.name, name),
        eq(waTemplates.languageCode, languageCode),
      ),
    )
    .limit(1);
  return row;
}

/**
 * Find every language variant of a template by name (no language filter). Used when the caller
 * only has a name to go on, e.g. a webhook status update carrying no `message_template_language`.
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function getWATemplatesByName(
  db: Db,
  channelId: string,
  name: string,
): Promise<WATemplateRow[]> {
  return db
    .select()
    .from(waTemplates)
    .where(and(eq(waTemplates.channelId, channelId), eq(waTemplates.name, name)));
}

/**
 * Update a template's synced state (status, category, parameter count, external id).
 * Tenant scoping is implicit: each tenant has its own database.
 */
export async function updateWATemplate(
  db: Db,
  templateId: string,
  fields: Pick<WATemplateRow, 'status' | 'category' | 'parameterCount' | 'externalId'>,
): Promise<void> {
  await db
    .update(waTemplates)
    .set({ ...fields, updatedAt: new Date() })
    .where(eq(waTemplates.id, templateId));
}

/**
 * Of `conversationIds`, the ones where the search term matches an original message body; the
 * others in a search result matched through a translation only (spec §15.4 "tagged with which
 * one matched").
 */
export async function conversationsMatchingOriginal(
  db: Db,
  conversationIds: readonly string[],
  search: string,
): Promise<Set<string>> {
  if (conversationIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ id: messages.conversationId })
    .from(messages)
    .where(
      and(
        inArray(messages.conversationId, [...conversationIds]),
        ilike(messages.body, `%${escapeLike(search)}%`),
      ),
    );
  return new Set(rows.map((row) => row.id));
}
